---
name: blender-models
description: Making 3D models or meshes in Blender for Roblox, and exporting them so they import cleanly.
---

# Blender models for Roblox

## Plan it first

- Settle the style, the size in studs and which pieces have to move. Pieces that move or change color need to be separate objects.
- If the user gave a picture, list its main shapes and proportions before modeling.
- Treat one Blender unit as one stud. A character is about 5 studs tall.

## Modeling

- Start from simple shapes at the right proportions, and look at them before adding detail.
- Keep triangles low. A small prop needs a few hundred, and a detailed one a few thousand. Roblox refuses a single mesh with more than 20,000.
- Bevel the edges people will see. Perfectly sharp edges look unfinished.
- Give everything thickness. Roblox hides the back of a face, so a flat sheet disappears from behind.
- Use modifiers such as mirror, array and bevel, and apply them before exporting.
- Give objects clear names, because Studio keeps them.

## Before exporting

- Apply rotation and scale.
- Merge doubled vertices, remove loose ones, and recalculate the normals to point outward.
- Put the origin at the bottom center, or at the hinge of a piece that turns.
- Count the triangles of each object after its modifiers.

## Materials

- Blender's procedural materials don't carry over. Only plain colors and image textures do, and images need UVs.
- Use one material for each object. Split the object if it needs more.
- For a simple, stylized look, separate objects with plain colors are easiest to recolor in Studio.

## Exporting

- Export FBX or GLB, with only the objects you made selected, into the folder Lemonade gave you.
- Tell the user the full path of the file, its size in studs and its triangle count.
- To import it, the user opens Studio's 3D Importer and picks the file. Have them check that the size in studs matches before importing.

## Before saying it's done

- Look at the model from the front, the side and above, and compare it to what was asked. Fix what's off, then look again.
