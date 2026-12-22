<img src="resources/icon.png" alt="" width="96">

# Lemonade

Lemonade is an ADE for running coding agents side by side, suitable for all kinds of game development. Lemonade works with agents you already use: Claude Code, Codex and Antigravity.

Open two places in Studio, start a thread in each, and let both agents work at the same time. Each one can use Studio's tools only on its own place.

> **Status:** early development (v0.1). 


## Features

### Threads

- Run several threads at once, and stop any of them without affecting the others.
- Pick Claude Code, Codex or Antigravity for each thread, along with a model and reasoning effort. You can switch any of them mid-thread: a new provider gets the conversation so far, but not what you always allowed the last one.
- Hand a thread off to a new one that knows what was said, when it gets too long or you want to branch off.
- See where context was handed off, from which agent or thread to which.
- Keep threads in groups. Each group is a folder that its agents work in: open one you already have, or let Lemonade make a new one for a Roblox place or a project. A folder has one group, so opening it again starts a thread in the group it has. You can search and pin groups, and drag threads to reorder them.
- Settle a thread when you're done with it. Sending another message brings it back.
- Attach images to messages.
- Read code in color, in replies and diffs, for the languages of Roblox, s&box, Godot, Unity and Unreal. Copy it with a click.
- See what the agent is doing as it works: its thinking, commands, edits and tool calls. Open any of them for its input and output.
- Close the window while threads are working and they carry on in the tray. Windows notifies you when one needs an answer.
- Come back after a restart: conversations are saved and pick up where they left off.

### Delegation

- Ask an agent to give a task to another one, such as "have Codex review this". It works in a thread of its own, which you can open, and its reply goes back to the agent that asked.
- The new thread gets the same access level, but nothing you always allowed. In **Asks first**, starting it asks too.
- An agent waits for one task at a time, and tasks can't be passed on. Stopping a thread stops the task it's waiting for, and so does the agent cancelling just that call.

### Access

Each thread has its own access level. New ones start with **Full access**, and a handed off one keeps the level it had:

| Level | What the agent can do |
|---|---|
| **Asks first** | Asks before editing or running commands, unless you've already allowed it. You can always allow an action for that thread. |
| **Auto** | Edits files in the group's folder without asking. A model checks other actions and lets safe ones through, and you may be asked about the rest. |
| **Full access** | Edits and runs anything on your PC without asking. |

### Roblox Studio

- See which places are open in Studio, and start a thread in one with a click. The title bar says when the shown thread's place is open.
- Agents use Studio's own MCP server to read and edit scripts, inspect the game and more.
- Lemonade checks every Studio tool call and refuses any aimed at another place, at every access level. Agents can't open or close places either.

### Blender

- Install the Blender add-on from Settings.
- While Blender is open, agents can build models in it, look at them from any side, and export them to the group's folder as FBX or GLB. Attach pictures to a message as references.
- Their scripts can only change the scene. They can't reach your files, other programs or the internet.
- Only one thread has Blender at a time, so agents don't undo each other's work.

### Hand off

Point at a thread in the sidebar and click the arrow to carry on in a new thread that knows what was said. It gets the messages, or their newest part if they're long, and which files were edited, but not the tool calls or images.

Or drag a thread from the sidebar onto the open one to attach it. What was said in it so far goes along with your next message, once.

### Side panel

Open these as tabs, move one to the lower half to see two at once, or let the panel cover the conversation.

- **Changes:** the edits each thread made to files and Studio scripts, shown as diffs. This doesn't need Git. Changes made by shell commands or by running Luau aren't listed.
- **Vault:** browse an Obsidian vault in its own folders, add notes to a message, and save screenshots to the vault. Only the notes you add are sent.

### Connections

The link button at the bottom of the sidebar shows what's open in Studio and Blender, and which threads are working there. Start a thread in an open place from here too.

### Skills

- Keep instructions for kinds of work, such as making models or writing scripts, in one place. Every thread can use them, with any agent.
- Agents see each skill's description, and read the whole skill when it fits what you asked for.
- Lemonade starts you off with skills for Roblox scripts, building with parts, and Blender models. Change or delete them as you like.
- Add one with the book button at the bottom of the sidebar, or ask an agent to write one. Skills from elsewhere work too, if they're folders with a `SKILL.md`.

### Usage

- See plan limits, plus tokens and estimated cost for the last 7, 30 or 90 days, in a small window of its own.
- See the limit resets Codex has saved up for you and when they expire, and use one.
- It covers Codex, Claude Code and Antigravity on this PC, including use outside Lemonade.

### Settings

- Install, sign in to and sign out of Claude Code, Codex and Antigravity. When one has a new version, a button at the bottom of the sidebar installs it with the agent's own updater.
- When Lemonade has a new version, a button above that one downloads it, and then restarts Lemonade to install it.
- Hide account emails with streamer mode, which is on by default.
- Zoom with Ctrl and +, - or 0.
- Hide the sidebar with Ctrl+B and the side panel with Ctrl+Alt+B. Ctrl+[ and Ctrl+] go back and forward through the threads you had open.
- Choose light, dark or system colors, with the default, Citrus, Shade, Glade or Purple theme.


### Connect Roblox Studio

Open a place in Studio and it should show up in Lemonade. If it doesn't, turn on **Assistant → … → Manage MCP Servers → Enable Studio as MCP server** in Studio.

### Connect Blender

1. Install Blender with its regular installer.
2. In Lemonade, open **Settings** and set up Blender under **Tools**.
3. Open Blender, or restart it if it was open. It appears under **Connections** once it's connected.

## Build the installer

Lemonade is for Windows. With [Bun](https://bun.sh) installed:

```
bun install
bun run dist
```

This puts `Lemonade-Setup-<version>.exe` in `dist`. It installs for your Windows user only, without admin rights. It isn't signed, so Windows may warn about it when it's downloaded: choose **More info → Run anyway**.

To release a new version:

1. Raise `version` in `package.json`, commit it, and run `bun run dist`.
2. Make a GitHub release with that version as its tag, such as `v0.2.0`.
3. Attach `Lemonade-Setup-<version>.exe`, its `.blockmap` and `latest.yml` from `dist`. Installed copies look for the last one.

Uninstalling Lemonade keeps your threads, settings and skills.

## Your data

- Threads, messages and settings are stored on your PC in `%APPDATA%\lemonade`.
- Skills are in `%APPDATA%\lemonade\skills`.
- Groups you don't open from a folder get a new one in `%USERPROFILE%\Lemonade`.
- The CLIs keep their own sign-ins. Lemonade doesn't store your tokens.
- Messages, and whatever the agent reads while working, go to the provider you picked through its CLI.
- Lemonade has 0 telemetry

## Credits

Lemonade is an independent project. It isn't affiliated with Roblox, Anthropic, OpenAI, Google or the Blender Foundation.

Lemonade is heavily inspired by t3code, and its default colors follow t3code's T3 Chat theme. It isn't affiliated with T3 Tools. 