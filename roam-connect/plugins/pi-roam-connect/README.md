# Roam Connect

Build standalone TypeScript programs that watch Pi Roam objects, call their methods and message agents. Start with **`edic.roam.connect:bootstrap`**.

Ask your agent to watch a document. It can prepare a normal Node project and ask you for a separate Person with access to specific things. Review the targets and roles in the conversation or Inbox. Approval creates a reusable local login or extends an existing Person for every program using it. It does not authorize one particular script.

**Trust the OS account, not just the proposed code.** Any process running as that account can reuse the login. The Agent thing's Participant role includes reading transcripts, sending messages, stopping runs and archiving subagents across this session. To revoke, remove the Person in **All people**. Stopping a program or removing the plugin does not revoke access.

## Agent tools

Local plugin 0.3.0 uses the unchanged 0.2.0 Node client. In **Settings → Agent tools**, control the four actions independently; `manage` controls agent management of these switches. Disabling a tool does not cancel pending requests or revoke access. See `edic.roam.connect:operations` for source changes and rollback.

## For agents

In Code Mode, run `return await api("edic__roam__connect__tools")`. The old `pi_roam_connect` namespace has no alias. For an older receipt, use the new `status` with the original request ID in the originating session. Do not resubmit.

```ts
return (await tools.pi__docs__tools__read({doc: "edic.roam.connect:bootstrap"})).text;
```

Check `edic__roam__connect__tools__profiles` for existing identities and their roles first. Use `edic__roam__connect__tools__request` to create a new Person or `edic__roam__connect__tools__extend` to ask for one additional role. Check `edic__roam__connect__tools__status` after the decision. The program itself uses `pi-roam-connect` and native Pi Roam contracts. The plugin does not run, restart or deploy code.
