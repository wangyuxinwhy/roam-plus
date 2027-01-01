# Upgrade and rollback

## Switch from 0.2.0 to local 0.3.0

1. Record the current source, version and outstanding request IDs. Pause new requests and automated retries. Keep a recoverable copy of the old source. Do not overwrite the standalone checkout or move profiles.
2. Check Pi Roam 1.12.0 with `pi.harness`, `pi.control` and `pi.sign-in`. In Plugins, remove the previous Roam Connect source before adding the absolute path to the versioned module root (for example `/absolute/path/to/releases/roam-connect/0.3.0-COMMIT`, containing `package.json` and `plugins/`). Neither the RoamPlus root nor a Git tag selecting that root installs Roam Connect.
3. Verify one loaded `edic.roam.connect` at 0.3.0. The Node client stays at 0.2.0. Existing People, logins and approval IDs do not need replacement.

For an isolated upgrade rehearsal, use a trusted checkout of the original 0.2.0 release. In the new module run `npm run test:upgrade -- /path/to/trusted-v0.2.0/plugins/pi-roam-connect`. This executes both plugin versions on a disposable Pi with synthetic identities. It tests removal and reinstallation, not the network or the operator’s actual access. `npm run test:reload` checks code retention across repeated reloads and removal in an isolated browser, worker and server.

## Check the effective tools

In **Settings → Agent tools**, find **Roam Connect tools** (`edic.roam.connect.tools`). The Pi default starts with all switches on. Use **Override here** for a narrower scope. The nearest applicable Thing controls the four actions; agents need Use. `manage` controls `make`, `config` and `switch`, not the four actions. To restrict management, turn `manage` off on the effective Thing rather than just hiding it: when none is held, management tools may still appear. Native permissions still apply.

Before switching, inventory scripts, prompts, copied skills and subagent allowlists. Migrate intended callers only; keep an excluded agent excluded. Update references from `pi_roam_connect` to `edic__roam__connect__tools`. There is no alias. In Code Mode, run `return await api("edic__roam__connect__tools")` in each affected session. Expect each enabled action once, no disabled actions and no old namespace. Check denied callers as well as authorized ones. If an existing restriction cannot be preserved, keep the old source until it can be enforced. For example, to allow inspection without new approvals, leave `profiles` and `status` on and turn `request`, `extend` and `manage` off. This does not cancel running calls, revoke logins or stop watchers.

## Resume a pending approval

Review the existing card in the Inbox. Older messages may still use the old tool name. In the originating session with Work on This device, use the **original request ID**, including for an extension (not its `origin`):

```ts
return await tools.edic__roam__connect__tools__status({request: "ORIGINAL_REQUEST_ID"});
```

Never resend `request` or `extend` to recover a result. If `status` is disabled, ask the operator to review the policy. Wait for `ready` and verify current access before use. For `unavailable`, check All people and Share with the owner.

## Roll back to 0.2.0

**0.2.0 registers tools unconditionally and cannot enforce 0.3.0 switch settings.** Previously disabled actions may reappear. If the restrictions must remain, do not roll back to an enabled 0.2.0 plugin. Keep Roam Connect disabled or absent until equivalent controls are in place. Revoke access separately in Share or All people if needed.

Pause automation and review outstanding requests first. Record effective switches and overrides for a later upgrade. Remove the local source, then restore the previous pinned 0.2.0 source (`git:github.com/wangyuxinwhy/pi-roam-connect@v0.2.0` for the standalone release). Never install both. Restore matching scripts, skills and allowlists. Verify one loaded plugin, inspect `api("pi_roam_connect")`, and check existing receipts using that version's `status` with the same request IDs. Recheck policy before resuming automation.
