import {spawn,execFile,type ChildProcessWithoutNullStreams} from 'node:child_process'
import {promisify} from 'node:util'
import {existsSync,mkdirSync,readFileSync,renameSync,rmSync,statSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {PROJECT_ROOT,STORE_DIR} from '../config.js'
import {generacionVoces,idiomasVozGuardados} from '../cliente/voz-idiomas.js'
/** Proceso de voz del host: en macOS `sayd` (AVSpeechSynthesizer), en Windows `sayd.exe` (SAPI). Mismo protocolo de tuberías. */
export type ComandoVoz={exe:string;args?:string[]}
const fuenteVozWindows=()=>join(process.env.MANOS_WINDOWS_FUENTE||fileURLToPath(new URL('../../manos-windows/src',import.meta.url)),'SaydWindows.cs')
async function compilarSaydWindows(){
 const fuente=fuenteVozWindows(),directory=join(STORE_DIR,'live-voice'),exe=join(directory,`sayd-${createHash('sha256').update(readFileSync(fuente)).digest('hex').slice(0,12)}.exe`)
 if(existsSync(exe))return exe
 const windir=process.env.WINDIR||'C:\\Windows',csc=join(windir,'Microsoft.NET','Framework64','v4.0.30319','csc.exe')
 if(!existsSync(csc))throw new Error(`No encontré el compilador de .NET Framework 4 (${csc}). Viene con Windows 10/11.`)
 mkdirSync(directory,{recursive:true});const temporal=`${exe}.${process.pid}.tmp`
 // System.Speech vive en el GAC, no junto a csc.exe: sin la ruta completa csc no lo encuentra.
 const speech=join(windir,'Microsoft.NET','assembly','GAC_MSIL','System.Speech','v4.0_4.0.0.0__31bf3856ad364e35','System.Speech.dll')
 await promisify(execFile)(csc,['/nologo','/optimize','/target:exe',`/out:${temporal}`,`/r:${speech}`,'/r:System.Web.Extensions.dll',fuente],{timeout:60000,windowsHide:true}).catch(e=>{throw new Error(`No pude compilar la voz de Windows: ${String(e.stdout||'').slice(-800)}`)})
 try{renameSync(temporal,exe)}catch(error){rmSync(temporal,{force:true});if(!existsSync(exe))throw error}
 return exe
}
async function comandoDelHost():Promise<ComandoVoz>{
 if(process.platform==='win32')return {exe:await compilarSaydWindows()}
 if(process.platform!=='darwin')throw new Error('La voz del host requiere macOS o Windows.')
 const source=join(PROJECT_ROOT,'arbrain/server/services/live-voice/sayd.swift'),directory=join(STORE_DIR,'live-voice'),binary=join(directory,'sayd')
 mkdirSync(directory,{recursive:true})
 if(!existsSync(binary)||statSync(binary).mtimeMs<statSync(source).mtimeMs)await promisify(execFile)('/usr/bin/swiftc',['-O',source,'-o',binary],{timeout:60000})
 return {exe:binary}
}
export class SpeechFrames{
 private bytes:Buffer=Buffer.alloc(0)
 push(chunk:Buffer){
  this.bytes=Buffer.concat([this.bytes,chunk]);const frames:{id:number;rate:number;data:Buffer}[]=[]
  while(this.bytes.length>=12){const length=this.bytes.readUInt32LE(4);if(length>2_000_000)throw new Error('Invalid voice frame');if(this.bytes.length<12+length)break;frames.push({id:this.bytes.readUInt32LE(0),rate:this.bytes.readUInt32LE(8),data:this.bytes.subarray(12,12+length)});this.bytes=this.bytes.subarray(12+length)}return frames
 }
}
/** Marca de palabra de la MISMA síntesis que el audio (sayd con `marcas`): rango en el texto (UTF-16) y muestra de inicio. */
export type MarcaVoz={desde:number;largo:number;muestra:number}
type Job={controller:ReadableStreamDefaultController<Uint8Array>;ready:(rate:number)=>void;reject:(error:Error)=>void;started:boolean;bytes:number;cleanup:()=>void;marca?:(m:MarcaVoz)=>void}
export class WarmSpeech{
 private child:ChildProcessWithoutNullStreams|null=null
 private starting:Promise<void>|null=null
 private sequence=0
 private jobs=new Map<number,Job>()
 private idiomasHijo=''
 private generacionHijo=0
 constructor(private readonly comando?:ComandoVoz,private readonly idiomasVoz:()=>string=()=>idiomasVozGuardados().join(','),private readonly generacion:()=>number=generacionVoces){}
 async start(){
  const idiomas=this.idiomasVoz(),generacion=this.generacion()
  if(this.child&&!this.child.killed){
   // sayd elige la voz al arrancar: tras instalar una voz en Windows hay que reiniciarlo para que la vea.
   if((idiomas===this.idiomasHijo&&generacion===this.generacionHijo)||this.jobs.size)return
   const viejo=this.child;this.child=null;viejo.kill()
  }
  if(this.starting)return this.starting
  this.starting=(async()=>{
   const comando=this.comando??await comandoDelHost()
   const child=spawn(comando.exe,comando.args??[],{stdio:['pipe','pipe','pipe'],windowsHide:true,env:{...process.env,ARBRAIN_VOZ_IDIOMAS:idiomas}});this.child=child;this.idiomasHijo=idiomas;this.generacionHijo=generacion;const frames=new SpeechFrames()
   child.stderr.on('data',()=>{}) // Do not mix diagnostics with the framed PCM protocol.
   child.stdout.on('data',(chunk:Buffer)=>{
    try{for(const frame of frames.push(chunk)){
     const job=this.jobs.get(frame.id);if(!job)continue
     // rate 1 = marca de palabra (12 bytes); solo llegan si la petición las pidió.
     if(frame.rate===1){if(frame.data.length===12)job.marca?.({desde:frame.data.readUInt32LE(0),largo:frame.data.readUInt32LE(4),muestra:frame.data.readUInt32LE(8)});continue}
     if(!frame.data.length){if(!job.started)job.reject(new Error('La voz no produjo audio.'));job.controller.close();job.cleanup();this.jobs.delete(frame.id);continue}
     if(!frame.rate)throw new Error(frame.data.toString('utf8').slice(0,200))
     if(frame.rate<8000||frame.rate>96000)throw new Error('Frecuencia de voz inválida.')
     job.bytes+=frame.data.length;if(job.bytes>12_000_000)throw new Error('Límite de voz excedido.')
     if(!job.started){job.started=true;job.ready(frame.rate)}
     job.controller.enqueue(new Uint8Array(frame.data))
    }}catch(error){this.fail(error instanceof Error?error:new Error('Protocolo de voz inválido.'))}
   })
   child.on('error',error=>this.fail(error));child.on('exit',()=>{if(this.child===child){this.child=null;this.fail(new Error('El proceso de voz se cerró.'))}})
  })().finally(()=>{this.starting=null})
  return this.starting
 }
 private fail(error:Error){const child=this.child;this.child=null;child?.kill();for(const job of this.jobs.values()){job.reject(error);try{job.controller.error(error)}catch{}job.cleanup()}this.jobs.clear()}
 async stream(text:string,speed:number,signal:AbortSignal,marca?:(m:MarcaVoz)=>void,prioridad=false){
  await this.start();signal.throwIfAborted()
  if(this.jobs.size>=8)throw new Error('El servicio de voz está ocupado.')
  const child=this.child!;const id=++this.sequence
  let ready!:(rate:number)=>void,reject!:(error:Error)=>void
  const rate=new Promise<number>((resolve,fail)=>{ready=resolve;reject=fail})
  let controller!:ReadableStreamDefaultController<Uint8Array>
  const abort=()=>{const job=this.jobs.get(id);if(!job)return;child.stdin.write(JSON.stringify({id,cancel:true})+'\n');job.reject(new Error('Voz cancelada.'));try{job.controller.error(new Error('Voz cancelada.'))}catch{}job.cleanup();this.jobs.delete(id)}
  const timer=setTimeout(abort,30000)
  const body=new ReadableStream<Uint8Array>({start(c){controller=c},cancel(){abort()}})
  const cleanup=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort)}
  this.jobs.set(id,{controller,ready,reject,started:false,bytes:0,cleanup,marca});signal.addEventListener('abort',abort,{once:true})
  if(signal.aborted)abort()
  else child.stdin.write(JSON.stringify({id,text,rate:0.5+(speed-1)*(0.115/0.75),...(marca?{marcas:true}:{}),...(prioridad?{prioridad:true}:{})})+'\n')
  return {body,sampleRate:await rate}
 }
 close(){this.fail(new Error('Voz cerrada.'))}
}
let instance:WarmSpeech|undefined
export function warmSpeech(){return instance??=new WarmSpeech()}
export async function prewarmSpeech(){
 const audio=await warmSpeech().stream('Hola.',1.75,AbortSignal.timeout(15000))
 const reader=audio.body.getReader();for(;;){const {done}=await reader.read();if(done)break}
}
