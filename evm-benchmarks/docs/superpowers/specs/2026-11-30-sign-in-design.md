# Sign in: reads never ask for a key — design (short)

Date: 2026-11-30 · Status: approved (Aaron) · Plan 38c, before plan 39

## Intent

Aaron: opening the app now brings up the passkey sheet. Requests for a key should come from an explicit action: signing
in, or submitting a transaction.

**Cause:** every request to the worker (reads included) is signed by "You" when it is made. On open the app reads root
(`isIssuer`, root's local copy, contracts, live updates), so a passkey- or passphrase-protected "You" unlocks at once.
Plan 37 only made the first-run key unprotected.

## Goals

- **Reads never prompt.** A signed read whose key isn't open stops with `SignInNeeded` instead of unlocking.
  - A key protected with nothing is always open; others are open after an unlock until Lock or 15 idle minutes (today's
    vault behaviour; Aaron: 15 minutes is fine).
- **Sign in** — a button in the app bar while "You" isn't open, and in place of any read that stopped
  (`Sign in to read <chain>.`). It unlocks once (passkey sheet / passphrase prompt), then the stopped reads run again.
- **Actions still ask:** submitting, installing, creating a chain, registering a key, deploying, Generate/Import unlock
  as part of that click, as today.
- **Lock** (or the idle timeout) returns the app to "Sign in"; nothing prompts until the next explicit action.
- Local chains' reads never sign, so they work while signed out.

## Design (Claude's calls)

- `@evmb/keys`: `BrowserKeyVault.isOpen(a): Promise<boolean>` (a cached signer, or a `none` key) and an `onLock`
  callback (Lock and idle). `KeyVault` gains optional `isOpen?`; callers without it behave as today.
- `@mychain/workspace`: reads go through a `reader(purpose)` client that checks `keys.isOpen?.(me)` first and throws
  `SignInNeeded` (exported; message `Sign in to read.`); writes keep `client(purpose)`. `isIssuer` on open uses the
  reader, so it is simply false until sign-in.
- App: `signedIn` state from `isOpen(me)` (re-checked on choose, unlock and `onLock`); Sign in runs one unlock with
  purpose `Sign in`, then bumps the reread counters.

## Non-goals

- Session keys approved at sign-in (the worker takes them only for `POST call`) — backlog card.
- Changing the 15-minute idle lock.

## Approaches

- **A. Reads stop while locked; an explicit Sign in (chosen).** Small; the prompt always follows a click.
- **B. Sign-in approves a session key** that signs reads. The real key used once per session, but needs the worker to
  accept session keys for every read — a bigger change (backlog).
- **C. Keep prompting on the first read.** Today's behaviour; what Aaron is hitting.
