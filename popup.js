const canvas = document.getElementById("qrCanvas");
const selectedText = document.getElementById("selectedText");
const textSummary = document.getElementById("textSummary");
const statusLine = document.getElementById("status");
const errorMessage = document.getElementById("errorMessage");
const copyButton = document.getElementById("copyButton");
const saveButton = document.getElementById("saveButton");

let currentPngUrl = "";

async function loadText() {
  const { qrText = "" } = await browser.storage.local.get("qrText");
  return qrText;
}

function setStatus(message) {
  statusLine.textContent = message;
}

function renderQr(text) {
  selectedText.value = text;
  textSummary.textContent = `${text.length.toLocaleString()} characters selected`;

  const result = QrCode.create(text);
  QrCode.drawCanvas(result, canvas, 10);
  currentPngUrl = canvas.toDataURL("image/png");
}

async function copyPng() {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) {
    throw new Error("Could not create a PNG image.");
  }

  if (browser.clipboard && browser.clipboard.setImageData) {
    await browser.clipboard.setImageData(await blob.arrayBuffer(), "png");
    return "QR image copied.";
  }

  if (navigator.clipboard && window.ClipboardItem) {
    await navigator.clipboard.write([
      new ClipboardItem({
        [blob.type]: blob
      })
    ]);
    return "QR image copied.";
  }

  await navigator.clipboard.writeText(currentPngUrl);
  return "PNG data URL copied.";
}

copyButton.addEventListener("click", async () => {
  try {
    copyButton.disabled = true;
    setStatus(await copyPng());
  } catch (error) {
    setStatus(error.message || "Copy failed.");
  } finally {
    copyButton.disabled = false;
  }
});

saveButton.addEventListener("click", async () => {
  try {
    saveButton.disabled = true;
    await browser.downloads.download({
      url: currentPngUrl,
      filename: "selection-qr-code.png",
      saveAs: true
    });
    setStatus("Save dialog opened.");
  } catch (error) {
    setStatus(error.message || "Save failed.");
  } finally {
    saveButton.disabled = false;
  }
});

loadText()
  .then((text) => {
    if (!text) {
      throw new Error("No selected text was found. Select text on a webpage and use the context menu.");
    }
    renderQr(text);
  })
  .catch((error) => {
    canvas.hidden = true;
    copyButton.disabled = true;
    saveButton.disabled = true;
    errorMessage.hidden = false;
    errorMessage.textContent = error.message || "Could not create the QR code.";
  });
