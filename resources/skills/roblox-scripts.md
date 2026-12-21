---
name: roblox-scripts
description: Writing, changing or debugging Luau scripts for a Roblox game, including remotes, saving data and gameplay systems.
---

# Roblox scripts

## Before writing

- Search the place for how it already does things: its folders, module style, remotes and naming. Follow that over anything here.
- Find what else uses a script before changing it, such as every `require` of a module or every use of a remote.

## Where code goes

- `ServerScriptService`: server scripts, and modules only the server uses.
- `ServerStorage`: things only the server may see. Clients can read everything in `ReplicatedStorage`, so keep secrets out of it.
- `ReplicatedStorage`: modules, remotes and assets that both sides use.
- `StarterPlayerScripts` and `StarterGui`: client code and interface.
- Put logic in ModuleScripts, and keep Scripts and LocalScripts small.

## Never trust the client

- The server decides everything that matters: currency, damage, purchases, inventory, cooldowns.
- A client may send anything through a remote. In every `OnServerEvent` and `OnServerInvoke`, check each argument's type, range and ownership, the player's distance if it matters, and how often they call.
- Reject NaN in numbers with `n == n`, because it passes most range checks.
- Send what the player wants to do, never the result. `Buy:FireServer("Sword")`, not `Buy:FireServer("Sword", price)`.
- Don't use `InvokeClient`. A client that never answers holds up the server.

## Saving data

- Wrap every DataStore call in `pcall`, and retry a few times with a growing wait.
- Use `UpdateAsync` when the new value depends on the old one.
- If loading fails, don't save defaults over the player's data. Keep it unsaved, and tell the player.
- Save on `PlayerRemoving` and in `game:BindToClose`, and now and then in between.
- If the place already uses a data library, use that.

## Luau habits

- Use `task.wait`, `task.spawn`, `task.delay` and `task.defer`, not the old `wait`, `spawn` and `delay`.
- Get services with `game:GetService`.
- On the client, use `WaitForChild` for anything that has to load. With streaming on, parts of the Workspace may be missing or go away.
- Handle players who joined before `PlayerAdded` was connected, and characters that exist before `CharacterAdded` was.
- Disconnect connections and destroy instances you're done with. Per-player tables need clearing on `PlayerRemoving`.
- Prefer events over loops that check something each frame. Multiply by the delta time in those that must run each frame.
- Add types to a module's public functions if the place uses them.

## Before saying it's done

- Read the script back, and check the console for errors.
- Playtest if the tools allow it. Otherwise say plainly that it wasn't run, and what the user should try.
