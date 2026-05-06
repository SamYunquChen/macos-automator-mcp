# Running as a launchd LaunchAgent (recommended for remote / TCC-required use)

The MCP server's `screenshot` tool, and any AppleScript/JXA call that uses
`System Events` for keyboard/mouse, requires macOS TCC permissions:
**Screen Recording**, **Accessibility**, and/or **Automation**. macOS will
*not* grant these permissions to a process started from an SSH session.

The fix is to run the server as a **LaunchAgent** in your interactive (GUI)
user session. The agent can then hold TCC permissions, and remote MCP
clients connect to it over HTTP (default: localhost; bind to a Tailscale
or LAN address for remote access).

## 1. Install Node.js (no Homebrew)

```bash
# arm64 Macs (Apple Silicon)
URL=https://nodejs.org/dist/v24.15.0/node-v24.15.0-darwin-arm64.tar.xz
# x86_64 Macs: replace arm64 with x64

mkdir -p ~/.local/node24
curl -sSL "$URL" -o /tmp/node24.tar.xz
tar -xJf /tmp/node24.tar.xz --strip-components=1 -C ~/.local/node24
~/.local/node24/bin/node --version  # should print v24.x.x
```

To uninstall: `rm -rf ~/.local/node24`.

## 2. Install the server

```bash
git clone https://github.com/steipete/macos-automator-mcp.git ~/macos-automator-mcp
cd ~/macos-automator-mcp
export PATH=~/.local/node24/bin:$PATH
npm install --no-fund --no-audit
npm run build
```

## 3. Install the LaunchAgent

```bash
USER_NAME=$(whoami)
mkdir -p ~/Library/LaunchAgents ~/Library/Logs
sed "s|REPLACE_USERNAME|$USER_NAME|g" \
  ~/macos-automator-mcp/launchd/com.steipete.macos-automator-mcp.plist \
  > ~/Library/LaunchAgents/com.steipete.macos-automator-mcp.plist

launchctl load ~/Library/LaunchAgents/com.steipete.macos-automator-mcp.plist
launchctl list | grep macos-automator-mcp   # should show a PID
```

Verify it's listening:

```bash
curl -sf -o /dev/null -w "%{http_code}\n" http://127.0.0.1:7421/mcp \
  -X POST -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"probe","version":"1"}}}'
# Expect 200
```

## 4. Grant TCC permissions

The first time the server tries to capture the screen, send a keystroke,
or talk to an app, macOS pops up a permission dialog. If you're remote
and can't see the dialog:

1. **Screen Recording** (required for `screenshot`):  
   System Settings → Privacy & Security → Screen Recording → enable
   `node` (the binary at `~/.local/node24/bin/node`).
2. **Accessibility** (required for keystroke/mouse via `System Events`):  
   System Settings → Privacy & Security → Accessibility → enable `node`.
3. **Automation** (per-app, granted on first AppleScript call to that
   app): typically prompted automatically.

After enabling Screen Recording or Accessibility for `node`, you must
restart the agent so it picks up the new permission grants:

```bash
launchctl unload ~/Library/LaunchAgents/com.steipete.macos-automator-mcp.plist
launchctl load   ~/Library/LaunchAgents/com.steipete.macos-automator-mcp.plist
```

## 5. Configure your MCP client

Anything that speaks Streamable HTTP MCP works. Example for Claude Code
(`~/.claude.json`):

```json
{
  "mcpServers": {
    "macos_automator": {
      "url": "http://<mac-tailscale-name>:7421/mcp"
    }
  }
}
```

For local-only use, replace the URL with `http://127.0.0.1:7421/mcp`.

## 6. Logs and uninstall

```bash
# Logs
tail -f ~/Library/Logs/macos-automator-mcp.err.log
tail -f ~/Library/Logs/macos-automator-mcp.out.log

# Stop and remove
launchctl unload ~/Library/LaunchAgents/com.steipete.macos-automator-mcp.plist
rm ~/Library/LaunchAgents/com.steipete.macos-automator-mcp.plist
```

## Security notes

- The HTTP server has **no authentication** of its own. Treat the bind
  address as the security boundary:
  - `127.0.0.1` — localhost only. Safe by default. For remote access,
    expose via `ssh -L 7421:localhost:7421 mac` or equivalent.
  - `0.0.0.0` — all interfaces. Only safe behind a Tailscale ACL,
    a host firewall, or a private VLAN. Do **not** put this on a
    public IP.
- The `screenshot` tool returns the entire screen contents. Anyone who
  can call this tool can see everything on your Mac — passwords, private
  chats, etc. Treat the MCP endpoint URL like a credential.
