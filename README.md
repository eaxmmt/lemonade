<img src="resources/icon.png" alt="" width="96">

# Lemonade

Lemonade is a lightweight Windows app for running coding agents side by side, built with Roblox development in mind. It puts a desktop interface on the agent CLIs you already use, Claude Code and Codex, and connects them to Roblox Studio and Blender without any MCP config to edit.

Open two places in Studio, start a thread in each, and let both agents work at the same time. Each one can use Studio's tools only on its own place.

> **Status:** early development (v0.1). It runs from source on Windows. There's no installer yet.

## The idea

**The CLIs do the agent work, and Lemonade adds the convenience.** Models, sessions and sign-ins stay with Claude Code and Codex. Lemonade starts them, shows what they say, asks for your approval and keeps your threads organized. If a CLI already does something, Lemonade doesn't rebuild it.

## Features

### Threads

- Run several threads at once, and stop any of them without affecting the others.
- Pick Claude Code or Codex for each thread, along with a model and reasoning effort. A thread keeps its provider once it has started.
- Keep threads in groups, one for each Roblox place or project folder. You can search and pin groups, and drag threads to reorder them.
- Settle a thread when you're done with it. Sending another message brings it back.
- Attach images to messages.
- Close the window while threads are working and they carry on in the tray. Windows notifies you when one needs an answer.
- Come back after a restart: conversations are saved and pick up where they left off.

### Access

Each thread has its own access level:

| Level | What the agent can do |
|---|---|
| **Asks first** | Asks before editing or running commands, unless you've already allowed it. You can always allow an action for that thread. |
| **Auto** | A model checks each action and lets safe ones through. You may be asked about the rest. |
| **Full access** | Edits and runs anything on your PC without asking. |

### Roblox Studio

- See which places are open in Studio, and start a thread in one with a click.
- Agents use Studio's own MCP server to read and edit scripts, inspect the game and more.
- Lemonade checks every Studio tool call and refuses any aimed at another place, at every access level. Agents can't open or close places either.

### Blender

- Install the Blender add-on from Settings.
- While Blender is open, agents can build models in it and export them to the group's folder.
- Only one thread has Blender at a time, so agents don't undo each other's work.

### Side panel

- **Changes:** the edits each thread made to files and Studio scripts, shown as diffs. This doesn't need Git. Changes made by shell commands or by running Luau aren't listed.
- **Vault:** browse an Obsidian vault, add notes to a message, and save screenshots to the vault. Only the notes you add are sent.
- **Usage:** plan limits, plus tokens and estimated cost for the last 7, 30 or 90 days. It covers Codex, Claude Code and Antigravity on this PC, including use outside Lemonade.
- **Integrations:** what's open in Studio and Blender, and which threads are working there.

### Settings

- Install, sign in to and sign out of Claude Code, Codex and Antigravity. Antigravity is there for its account and usage only; threads can't use it.
- Hide account emails with streamer mode, which is on by default.
- Choose light, dark or system colors, with the default or Citrus theme.

## Getting started

You need:

- Windows (x64)
- A recent [Node.js](https://nodejs.org) (developed on version 26) and [pnpm](https://pnpm.io)
- An account for Claude Code or Codex. Lemonade can install the CLI and open its sign-in page.
- Optional: Roblox Studio and Blender

```sh
git clone https://github.com/eaxmmt/lemonade.git
cd lemonade
pnpm install
pnpm dev
```

The first run also downloads Electron and [uv](https://github.com/astral-sh/uv), which runs the Blender tools.

### Connect Roblox Studio

Open a place in Studio and it should show up in Lemonade. If it doesn't, turn on **Assistant → … → Manage MCP Servers → Enable Studio as MCP server** in Studio.

### Connect Blender

1. Install Blender with its regular installer, open it once, then close it.
2. In Lemonade, open **Settings → Providers** and set up Blender under **Tools**. The first setup needs an internet connection.
3. Open Blender. It appears in the side panel once it's connected.

## Your data

- Threads, messages and settings are stored on your PC in `%APPDATA%\lemonade`.
- Groups without a folder of their own get one in `%USERPROFILE%\Lemonade`.
- The CLIs keep their own sign-ins. Lemonade doesn't store your tokens.
- Messages, and whatever the agent reads while working, go to the provider you picked through its CLI.

## Development

Lemonade is an Electron app written in TypeScript and React, with SQLite for storage.

| Command | What it does |
|---|---|
| `pnpm dev` | Run the app and reload the interface as you edit |
| `pnpm check` | Check types and run the tests |
| `pnpm build` | Build into `out/` |
| `pnpm start` | Build and run without the dev server |

| Path | What's there |
|---|---|
| `src/main/` | Running agents, storage, and the Studio and Blender connections |
| `src/preload/` | The bridge between the window and the main process |
| `src/renderer/` | The interface |
| `src/shared.ts` | Types used on both sides |
| `scripts/` | Downloading uv and updating the price list |

## Credits

Blender support uses [MCP for Blender](https://github.com/ahujasid/blender-mcp), a community project that Lemonade runs as a separate program.

Lemonade is an independent project. It isn't affiliated with Roblox, Anthropic, OpenAI, Google or the Blender Foundation.
