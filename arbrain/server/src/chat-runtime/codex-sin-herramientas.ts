export const SIN_HERRAMIENTAS: Record<string, unknown> = {
  'agents.enabled': false, notify: [], web_search: 'disabled', project_doc_max_bytes: 0, mcp_servers: {},
  'apps._default.enabled': false, 'apps._default.destructive_enabled': false, 'apps._default.open_world_enabled': false,
  'skills.include_instructions': false,
  ...Object.fromEntries(['shell_tool','unified_exec','apply_patch_freeform','apps','connectors','plugins','remote_plugin',
    'hooks','codex_hooks','plugin_hooks','memories','memory_tool','multi_agent','multi_agent_v2','collab','enable_fanout',
    'goals','computer_use','browser_use','browser_use_external','in_app_browser','js_repl','code_mode','code_mode_host',
    'code_mode_only','image_generation','imagegenext','tool_search','tool_suggest','skill_search','skill_mcp_dependency_install',
    'search_tool','request_permissions','request_permissions_tool','send_async_message','recommended_plugins',
    'in_app_local_automation','remote_control','view_image','shell_snapshot','shell_snapshot_v2',
  ].map(k => [`features.${k}`, false])),
  'features.skip_host_skill_discovery': true,
}
