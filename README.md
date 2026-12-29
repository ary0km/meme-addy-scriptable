# Meme Wallets Widget (iOS Scriptable)

A lightweight iOS [Scriptable](https://scriptable.app/) home-screen widget that tracks 24-hour active meme buyer wallets on **Solana**, **Base**, and **BNB Chain**, and records a daily historical curve in Beijing time (UTC+8).

## Features

- **No API key**: Uses the GeckoTerminal public API — 1 request per chain (~90 KB total, about 1 second).
- **7-day widget chart + full history**: The widget shows a 7-day rolling trend. Running the script in the Scriptable app shows the full curve since first run, with CSV / JSON export.
- **Automatic persistence**: History is saved as `meme-active-wallets-history.json` in iCloud Drive, falling back to local storage when iCloud is unavailable.

## Setup

1. Install **Scriptable** on your iPhone.
2. Save [`meme-wallets-lite.js`](./meme-wallets-lite.js) to `iCloud Drive → Scriptable`.
3. Open Scriptable, run `meme-wallets-lite`, and tap **Force refresh today's data** to record the first day.
4. On the home screen, add a medium or large **Scriptable** widget, then edit it and set Script to `meme-wallets-lite`.

## Methodology

- **Solana**: Top 20 most active PumpSwap pools by 24h transaction count.
- **Base / BNB**: Trending pools, page 1, excluding major coins and stablecoins.
- For each pool, the script reads `transactions.h24.buyers` (unique buyer addresses in the past 24 hours). If a token has multiple pools, only the largest buyer count is kept, then those values are summed. This is a pool-level activity proxy, not a cross-chain deduplicated wallet count.
- The chart defaults to per-chain normalized mode (`chartMode: "normalized"` in `CONFIG`). Set it to `"raw"` to plot raw values.

## License

[MIT](./LICENSE)
