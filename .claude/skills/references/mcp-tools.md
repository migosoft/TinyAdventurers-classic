# Blender MCP Tool Catalog (official Blender Lab server)

Adapted for this project on 2026-12-03 (#514). The pack (`arjun988/blender-skills`) was written for the community server
`ahujasid/blender-mcp`; this project uses the **official Blender Lab MCP server** (`projects.blender.org/lab/blender_mcp`),
registered in Claude Code as the MCP server `blender`. Its tools are `mcp__blender__<name>`. Every tool name in these skills
is already the official one. **The MCP tool descriptors are authoritative.**

## Start

- Blender 5.2.5 LTS under `~/opt/blender-5.2.5-linux-x64/`. Start the window with `~/.local/bin/blender-mcp-gui` (passes
  `--online-mode`; without it the add-on opens no socket on localhost:9876). The interactive tools need that window.
- The `*_for_cli` tools need no window: they open a `.blend` with `blender --background`.
- Blender and the game's browser shots share the GPU: never run GPU shot runs and Blender work at the same time.

## Tools

| Need | Tool |
|------|------|
| Run `bpy` code in the open Blender | `execute_blender_code` (assign a JSON-serialisable dict to `result` to return data) |
| Run `bpy` code headless on a file | `execute_blender_code_for_cli` (`blend_file`, `code`; synchronous only) |
| Scene overview (collections, objects) | `get_objects_summary` |
| One object (transforms, modifiers, materials) | `get_object_detail_summary` (`name`) |
| File summary | `get_blendfile_summary_datablocks`, `_path_info`, `_missing_files`, `_of_linked_libraries`, `_usage_guess` (each also `_for_cli`) |
| Viewport screenshot | `get_screenshot_of_area_as_image` (`area_ui_type: "VIEW_3D"`) |
| Whole window screenshot | `get_screenshot_of_window_as_image`; as layout JSON: `get_screenshot_of_window_as_json` |
| Frame an object in the viewport | `jump_to_view3d_object_by_name` (`allow_edits` to unhide) |
| Render to a file | `render_viewport_to_path` (current settings), `render_thumbnail_to_path` (small, fast) |
| Switch editor / tab | `jump_to_tab_by_name`, `jump_to_tab_by_space_type`, `jump_to_view3d_object_data_by_name` |
| Python API / manual lookup | `search_api_docs`, `get_python_api_docs`, `search_manual_docs` |

Not in this server (the community server had them): no dedicated create/modify/material/export tools, no Poly Haven, no
Hyper3D or Hunyuan3D generation. Everything that changes the scene goes through `execute_blender_code`. Where these
skills say "use the MCP object creation / modifier / material / export tool", write `bpy` in `execute_blender_code`.

## Agent Protocol

```
1. Verify the connection: get_objects_summary
2. Create the collection hierarchy (COL_ prefix; the game's exporter reads the collection `export`, see below)
3. Execute operations incrementally with execute_blender_code
4. Query state after each phase (get_objects_summary / get_object_detail_summary)
5. Screenshot the viewport (get_screenshot_of_area_as_image VIEW_3D) or render to a file to validate
6. Run the validation checklist before export
```

## Scene Inspection (Run First)

Before any edit, query the current state: object names and types, polygon counts, active collection, material
assignments, selection state. Prevents assumptions about empty vs populated scenes.

## Using execute_blender_code

- Return data by assigning a dict to `result`, not with `print`.
- Set mode, active object and selection explicitly; operators change them as a side effect.
- In Edit Mode use `bmesh` and flush it back (`bmesh.update_edit_mesh` / `bm.to_mesh`).
- Call `bpy.context.view_layer.update()` before reading world matrices or modifier results.
- **Save the `.blend` before risky code** (`bpy.ops.wm.save_mainfile()`).

## Common bpy Patterns

### Create Collection

```python
import bpy
col = bpy.data.collections.new("COL_Props")
bpy.context.scene.collection.children.link(col)
```

### Rename Object

```python
obj.name = "SM_Crate_01"
obj.data.name = "SM_Crate_01"
```

### Apply Transforms

```python
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
bpy.context.view_layer.objects.active = obj
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
```

### Merge by Distance

```python
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=0.0001)
bpy.ops.object.mode_set(mode='OBJECT')
```

## Viewport Screenshots

Capture the viewport to validate silhouette at the gameplay angle, material appearance, lighting mood, and scale
against a reference object. For a fixed, repeatable view render to a file with a placed camera.

## Export to the game (Tiny Adventurers)

The game does not use FBX or glTF. Mesh objects in the collection `export` go into the game's skin format through the
project's exporter (`client/scripts/blender/export-skin.py`, see its header): game axes are `(x, z, -y)` of Blender's
(the model faces -Y in Blender), 1 m = 1 builder unit (a human is 1.8 tall), bones by vertex group names or the object's
custom property `ta_bone`, per-point `info` from a float colour attribute `info`. Run it headless:
`~/opt/blender-5.2.5-linux-x64/blender --background <file.blend> --python client/scripts/blender/export-skin.py -- <out.json>`.
Materials, rigs and animation stay in the game's code: model shapes only.

## Error Recovery

| Error | Action |
|-------|--------|
| Connection refused | Blender not started with `blender-mcp-gui`, or the add-on's server stopped: ask the user |
| Timeout | Break the operation into smaller steps |
| Object not found | Re-query the scene; verify the name |
| Code execution error | Read the traceback; fix; retry |
