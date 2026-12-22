// Compose a public log submission locally. Draft autosaves only to one per-site draft key;
// never touches the visitor's pile. Private envelope travels only inside the visitor's own mailed packet.
import { contentSha256 } from "./link-chain.js";
import { canonicalPayload, buildSubmissionPacket } from "./public-log-format.js";

const segs = location.pathname.split("/").filter(Boolean);
const segment = segs.length && !segs[0].endsWith(".html") ? segs[0] : "local";
const DRAFT_KEY = `${segment.toLowerCase()}.public-log-draft.v1`;

const labelInput = document.getElementById("label");
const bodyInput = document.getElementById("body");
const previewEl = document.getElementById("preview");
const draftStatus = document.getElementById("draft-status");
const consentBoxes = document.getElementById("consent-boxes");
const downloadBtn = document.getElementById("download-packet");
const mailBtn = document.getElementById("mailto-btn");
const downloadDraftBtn = document.getElementById("download-draft");
const clearBtn = document.getElementById("clear-draft");
const gpgHelp = document.getElementById("gpg-help");
const noticeLink = document.getElementById("notice-link");
const mailboxShown = document.getElementById("mailbox-shown");
const importKeyRow = document.getElementById("import-key-row");

let config = {
  contactMailbox: "",
  noticeVersion: "v0-draft",
  gpgPublicKeyPem: "",
  gpgKeyId: "",
  consentLabel: "I agree to public posting of the text shown in the preview above.",
  extraConsentLabel: "",
  extraConsentRequired: false,
};
let noticeSha = "";
let checkboxEls = [];
let timer = null;

function selectedEncoding() {
  return document.querySelector('input[name="encoding"]:checked')?.value || "pgp-sloth-sender";
}
function fieldEncoding() {
  return selectedEncoding() === "plaintext" ? "plaintext" : "pgp";
}
function currentFields() {
  return { encoding: fieldEncoding(), label: labelInput.value, body: bodyInput.value };
}

function saveDraftNow() {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ label: labelInput.value, encoding: selectedEncoding(), body: bodyInput.value }));
    draftStatus.textContent = "Draft autosaved in this browser.";
  } catch {
    draftStatus.textContent = "Draft autosave unavailable — use Download draft to keep a file on your device.";
  }
}
function scheduleDraft() {
  clearTimeout(timer);
  timer = setTimeout(saveDraftNow, 500);
}

function restoreDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return;
    const d = JSON.parse(raw);
    if (typeof d.label === "string") labelInput.value = d.label;
    if (typeof d.body === "string") bodyInput.value = d.body;
    if (typeof d.encoding === "string") {
      const radio = document.querySelector(`input[name="encoding"][value="${d.encoding}"]`);
      if (radio) radio.checked = true;
    }
    draftStatus.textContent = "Restored autosaved draft from this browser.";
  } catch {}
}

function renderConsentBoxes() {
  consentBoxes.textContent = "";
  checkboxEls = [];
  const linkRow = document.createElement("p");
  linkRow.className = "fine";
  const link = document.createElement("a");
  link.href = "./public-logs-notice.html";
  link.target = "_blank";
  link.rel = "noopener";
  link.textContent = "Open the public logs notice in a new tab";
  linkRow.appendChild(link);
  consentBoxes.appendChild(linkRow);

  const items = [{ text: config.consentLabel, required: true }];
  if (typeof config.extraConsentLabel === "string" && config.extraConsentLabel.trim()) {
    items.push({ text: config.extraConsentLabel, required: config.extraConsentRequired !== false });
  }
  items.forEach((item, i) => {
    const wrap = document.createElement("div");
    wrap.className = "consent";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.id = `consent-${i}`;
    cb.dataset.required = item.required ? "yes" : "no";
    cb.dataset.label = item.text;
    cb.addEventListener("change", updateState);
    const lab = document.createElement("label");
    lab.htmlFor = cb.id;
    lab.textContent = item.text;
    wrap.append(cb, document.createTextNode(" "), lab);
    consentBoxes.appendChild(wrap);
    checkboxEls.push(cb);
  });
}

function renderGpgHelp() {
  const enc = selectedEncoding();
  if (enc === "plaintext") {
    gpgHelp.textContent = "Plaintext mode: anyone on the internet will be able to read this text once published.";
  } else {
    const keyId = config.gpgKeyId || "<Sloth-key-fingerprint>";
    const recipients = enc === "pgp-sloth-sender"
      ? `-r ${keyId} -r <your-own-key-id>`
      : `-r ${keyId}`;
    gpgHelp.textContent = `Encode manually on your device first (never type private keys into a page): gpg -e -a ${recipients} your-note.txt — then paste only the -----BEGIN PGP MESSAGE----- block below. Label above stays public; leave it blank or a nickname.`;
  }
  if (config.gpgPublicKeyPem && config.gpgPublicKeyPem.includes("BEGIN PGP PUBLIC KEY BLOCK")) {
    importKeyRow.hidden = false;
  } else {
    importKeyRow.hidden = true;
  }
}

function updateState() {
  renderGpgHelp();
  let canonicalPreview = "";
  let errMsg = "";
  try {
    canonicalPreview = canonicalPayload(currentFields());
  } catch (e) {
    errMsg = e.message;
  }
  previewEl.textContent = canonicalPreview || `(Not ready: ${errMsg})`;

  const allRequiredChecked = checkboxEls.every((cb) => cb.dataset.required === "no" || cb.checked);
  downloadBtn.disabled = !(allRequiredChecked && canonicalPreview);

  // mailto: short plaintext ONLY — never GPG armor (URL mangling risk) and never long bodies.
  const canMail = Boolean(config.contactMailbox) && fieldEncoding() === "plaintext" && canonicalPreview.length <= 1800;
  mailBtn.disabled = !canMail;
  mailBtn.textContent = config.contactMailbox
    ? "Open short plaintext in mail app"
    : "Mail button (address set by maintainer at release)";
  mailboxShown.textContent = config.contactMailbox
    ? `Review mailbox: ${config.contactMailbox}`
    : "Review mailbox address: set by maintainer before release.";
}

function downloadBlob(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

downloadBtn.addEventListener("click", () => {
  try {
    const packet = buildSubmissionPacket({
      fields: currentFields(),
      noticeVersion: config.noticeVersion,
      noticeSha256: noticeSha,
      consentLabels: checkboxEls.filter((c) => c.checked).map((c) => c.dataset.label),
    });
    downloadBlob(`public-log-packet-${fieldEncoding()}.json`, JSON.stringify(packet, null, 2) + "\n");
    draftStatus.textContent = "Packet downloaded — draft kept in browser. Attach the packet file to an email to the review mailbox (never send privateEnvelope anywhere public).";
  } catch (e) {
    draftStatus.textContent = `Cannot build packet: ${e.message}`;
  }
});

mailBtn.addEventListener("click", () => {
  if (mailBtn.disabled) return;
  let canonicalPreview = "";
  try { canonicalPreview = canonicalPayload(currentFields()); } catch { return; }
  const subject = encodeURIComponent("Acta public log — plaintext submission");
  const href = `mailto:${config.contactMailbox}?subject=${subject}&body=${encodeURIComponent(canonicalPreview)}`;
  window.location.href = href;
  draftStatus.textContent = "Opened your mail app — draft kept in browser until you explicitly clear it. (Draft not cleared: opening mail does not prove it was sent.)";
});

downloadDraftBtn.addEventListener("click", () => {
  downloadBlob("public-log-draft.json", JSON.stringify(currentFields(), null, 2) + "\n");
});

clearBtn.addEventListener("click", () => {
  try { localStorage.removeItem(DRAFT_KEY); } catch {}
  labelInput.value = "";
  bodyInput.value = "";
  draftStatus.textContent = "Draft cleared from this browser.";
  updateState();
});

document.getElementById("import-pgp-key")?.addEventListener("click", () => {
  downloadBlob("logs-recipient-public.asc", config.gpgPublicKeyPem, "application/pgp-keys");
});

async function init() {
  try {
    const res = await fetch("./public-logs-config.json", { cache: "no-store" });
    if (res.ok) config = { ...config, ...(await res.json()) };
  } catch {}
  try {
    const noticeRes = await fetch("./public-logs-notice.html", { cache: "no-store" });
    if (noticeRes.ok) noticeSha = await contentSha256(await noticeRes.text());
  } catch {}
  noticeLink.href = "./public-logs-notice.html";
  restoreDraft();
  renderConsentBoxes();
  labelInput.addEventListener("input", () => { scheduleDraft(); updateState(); });
  bodyInput.addEventListener("input", () => { scheduleDraft(); updateState(); });
  for (const r of document.querySelectorAll('input[name="encoding"]')) r.addEventListener("change", () => { scheduleDraft(); updateState(); });
  updateState();
}

init();
