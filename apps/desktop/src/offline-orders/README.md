# P07: local reconciliation of paid orders

In Genyxo mode, under "Recent artifacts", open "Analyze orders CSV" and choose a file through the system control inside the dialog. One UTF-8 `.csv` of no more than 2,000,000 bytes is accepted, with the header `Order,Status,Total`. Only rows with the status `Paid` are included; other statuses are shown separately. The table shows the physical row numbers, the amount of each row and the reconciliation result. The currency is not calculated. The identifier and status are limited to 128 code units.

For duplicate paid IDs with different amounts, explicitly choose a row for each ID and press "Apply choices". Until then the total is unavailable. The choice and analysis apply only to the open in-memory copy; a new file, reset and closing the dialog do not carry the data over. The source is not changed. Drag-and-drop, persistent folders, network, system clipboard, writing and export are not used. Copying/export from the application is not claimed: there is no confirmed safe writing of a separate file in the WebView. An editor for other formats is not connected.

Runs on Windows from the repository root:

```powershell
node --test apps/desktop/tests/offline-orders.test.mjs
pnpm --filter @genyxo/desktop run build
node apps/desktop/tests/offline-orders-browser.mjs apps/desktop/dist
```

The second test requires the Playwright present in the web workspace and an installed Edge; it launches only a headless page of the ordinary renderer on loopback and a synthetic file selection. This is not a test of the system dialog or an installed WebView2. The P05 security boundary, P06–P07 save/rollback, file grants, journal, export, installed Windows and macOS remain a separate acceptance.
