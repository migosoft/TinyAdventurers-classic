# Blender MCP Integration Rules

When Blender MCP is available, **execute operations through MCP** instead of describing manual UI steps.

**Setup:** the official Blender Lab MCP server, registered in Claude Code as `blender`; start Blender with `~/.local/bin/blender-mcp-gui`. See `mcp-tools.md`.

**Tool catalog:** See `mcp-tools.md` for the official server's tools and bpy patterns.

## Priority Order

1. Check MCP tool descriptors before any Blender operation
2. Read tool schemas for required parameters
3. Execute via MCP tools
4. Validate results via MCP scene queries
5. Only fall back to UI instructions if MCP lacks the capability

## MCP-First Operations

| Task | MCP Approach (official server) |
|------|--------------|
| Create objects, modify geometry, modifiers, UVs, materials, collections | `execute_blender_code` (bpy; this server has no dedicated tools for them) |
| Export to the game | the project's exporter, see `mcp-tools.md` "Export to the game" |
| Validation | `get_objects_summary`, `get_object_detail_summary`, `get_screenshot_of_area_as_image` (VIEW_3D) |

## Execution Protocol

```
1. Check the connection with get_objects_summary (tool list: mcp-tools.md)
2. Read schema for each tool before calling
3. If reference image attached → reference-analysis-template.md BEFORE step 4
4. Plan operation sequence (non-destructive first)
5. Execute step-by-step with validation between steps
6. get_screenshot_of_area_as_image (VIEW_3D) after camera, materials, lighting phases
7. Report object names, counts, and metrics after each phase
```

## Reference Image MCP Loop

When matching a photo:

| Step | MCP Tool |
|------|----------|
| Baseline | `get_screenshot_of_area_as_image` (VIEW_3D) |
| Audit scene | `execute_blender_code` (bounds, materials, collections) |
| Camera / geometry / materials / lights | `execute_blender_code` |
| Compare pass | `get_screenshot_of_area_as_image` (VIEW_3D) or render still via bpy |
| Save | `execute_blender_code` → `bpy.ops.wm.save_mainfile` |

See `reference-image-match.md` for full workflow and anti-patterns.

## Scene Organization via MCP

When creating assets, immediately establish:

```
Scene Root
├── COL_Reference
├── COL_Blockout
├── COL_HighPoly
├── COL_LowPoly
├── COL_Collision
├── COL_Lights
└── COL_Export
```

Naming prefixes: see `naming-conventions.md`

## Non-Destructive Defaults

- Create duplicates before destructive operations
- Keep backup collections hidden, not deleted
- Apply modifiers only at export phase unless required for downstream work
- Document modifier stack in planning output

## Validation Queries

After major phases, query via MCP:

- Object count and names
- Polygon/triangle counts per object
- Material count
- Collection membership
- Origin/pivot locations
- Transform application status

## Error Handling

If MCP call fails:
1. Read error message completely
2. Check if Blender is running and MCP connected
3. Verify object/mesh names match scene state
4. Retry with corrected parameters
5. Never silently skip failed operations

## Anti-Patterns

- ❌ "Press Tab to enter Edit Mode, then..."
- ❌ Long UI walkthroughs when MCP can execute
- ❌ Assuming scene state without querying
- ❌ Destructive apply without backup
- ❌ Export without validation pass

## Fallback Mode

When Blender MCP is unavailable:
- Provide concise planning and specifications
- Output Python `bpy` scripts the user can run
- Include validation checklist for manual verification
- Note which steps require MCP for full automation
