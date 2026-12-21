---
name: roblox-building
description: Building models, props, buildings or maps out of parts directly in Roblox Studio, without Blender.
---

# Building with parts in Roblox

## Plan it first

- Work out the overall size in studs before making anything. A character is about 5 studs tall, a doorway about 8 by 5, and a wall 1 thick.
- Look at what's already nearby, and match its scale, colors, materials and level of detail.
- Break the thing into named pieces, such as `Base`, `Legs` and `Roof`. Get the big shapes right before the details.

## Building

- Put everything in one `Model` with a clear name, and name the parts too.
- Set `Anchored = true` on whatever shouldn't move. Weld moving things with `WeldConstraint`, and anchor none of their parts.
- Work out positions from sizes with `CFrame`, relative to one origin, instead of guessing numbers. Two parts that touch are half of each one's size apart.
- Don't leave faces in exactly the same plane, because they flicker. Offset them by 0.05 studs or so.
- Set the `PrimaryPart`, and put the pivot at the bottom center so the model is easy to place.
- Use wedges, cylinders and balls for shape, not only blocks. A cylinder's length runs along its X axis.
- Repeat things with a loop in one script instead of many separate calls.

## Making it look good

- Use three or four colors: a main one, a darker or lighter one, and an accent.
- Pick materials on purpose. `SmoothPlastic` suits a clean, stylized look, and `Wood`, `Metal` or `Slate` a more real one.
- Add trim, bases and slight overhangs where big flat faces meet.
- Vary the size and rotation of natural things such as rocks and trees.

## Keeping it fast

- Turn off `CanCollide`, `CanTouch` and `CanQuery` on small decoration, and `CastShadow` on tiny parts.
- Don't spend parts on what no one will see.

## Before saying it's done

- Capture the screen from more than one side if the tools allow it. Look for gaps, floating parts, flicker and wrong scale, and fix them.
- Check that nothing meant to stay still is unanchored.
- Don't change or delete the user's own builds unless asked.
