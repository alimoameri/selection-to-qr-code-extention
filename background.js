const MENU_ID = "create-selection-qr-code";

browser.contextMenus.create({
  id: MENU_ID,
  title: "Create QR Code",
  contexts: ["selection"]
});

browser.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== MENU_ID || !info.selectionText) {
    return;
  }

  await browser.storage.local.set({
    qrText: info.selectionText,
    qrCreatedAt: Date.now()
  });

  await browser.windows.create({
    url: browser.runtime.getURL("popup.html"),
    type: "popup",
    width: 460,
    height: 640
  });
});
