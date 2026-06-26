# Selection QR Code Firefox Extension

Creates a Firefox context-menu action for selected webpage text. Choose **Create QR Code** to open a popup window with a QR code that can be copied as an image or saved as a PNG.

## Load in Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...**.
3. Select `manifest.json` from this folder.
4. Select text on any webpage, right-click it, and choose **Create QR Code**.

The QR generator is bundled in the extension and does not call an external service.
