// Read-only public log viewer. Never touches localStorage and never decrypts.
import { verifyPublicLogBundle } from "./public-log-format.js";

const statusEl = document.getElementById("status");
const headEl = document.getElementById("head");
const listEl = document.getElementById("entries");
const reverifyBtn = document.getElementById("reverify");

function downloadText(filename, text, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    const old = button.textContent;
    button.textContent = "Copied";
    setTimeout(() => { button.textContent = old; }, 1500);
  } catch {
    button.textContent = "Select text below";
  }
}

function renderItems(items) {
  listEl.textContent = "";
  for (const item of items) {
    const li = document.createElement("li");
    li.className = "entry";
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = `${item.ref} · link ${item.index + 1}`;
    li.appendChild(meta);

    if (item.withdrawn) {
      const gone = document.createElement("p");
      gone.className = "withdrawn";
      gone.textContent = "Withdrawn by the author — chain position kept.";
      li.appendChild(gone);
    } else {
      const label = document.createElement("p");
      label.className = "label";
      label.textContent = item.label ? item.label : "A visitor";
      li.appendChild(label);

      if (item.encoding === "pgp") {
        const note = document.createElement("p");
        note.className = "sealed-note";
        note.textContent = "Sealed with GPG — ciphertext is public and chain-verified; only the intended key holder(s) can open it on their own device.";
        li.appendChild(note);

        const pre = document.createElement("pre");
        pre.textContent = item.body;
        pre.className = "armor";
        li.appendChild(pre);

        const row = document.createElement("div");
        row.className = "row";
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.textContent = "Copy GPG block";
        copyBtn.addEventListener("click", () => copyText(item.body, copyBtn));
        const dlBtn = document.createElement("button");
        dlBtn.type = "button";
        dlBtn.textContent = "Download .asc";
        dlBtn.addEventListener("click", () => downloadText(`${item.ref}.asc`, item.body + "\n"));
        row.append(copyBtn, dlBtn);
        li.appendChild(row);
      } else {
        const body = document.createElement("p");
        body.className = "body";
        body.textContent = item.body;
        li.appendChild(body);
      }
    }
    listEl.appendChild(li);
  }
}

async function loadAndVerify() {
  statusEl.className = "status pending";
  statusEl.textContent = "Verifying chain and payloads locally in your browser…";
  headEl.textContent = "";
  listEl.textContent = "";
  try {
    const [chainRes, payloadsRes, keysRes] = await Promise.all([
      fetch("./public-logs.chain.json", { cache: "no-store" }),
      fetch("./public-logs.payloads.json", { cache: "no-store" }),
      fetch("./public-chain-keys.json", { cache: "no-store" }),
    ]);
    if (!chainRes.ok || !payloadsRes.ok || !keysRes.ok) throw new Error("could not fetch log files");
    const [chain, payloadsDoc, keys] = await Promise.all([chainRes.json(), payloadsRes.json(), keysRes.json()]);
    const result = await verifyPublicLogBundle(chain, payloadsDoc, keys);
    if (!result.ok) {
      statusEl.className = "status fail";
      statusEl.textContent = `Verification FAILED (${result.stage}): ${result.why}. Do not trust this log until checked.`;
      return;
    }
    statusEl.className = "status ok";
    statusEl.textContent = result.count === 0
      ? "Chain OK — 0 published entries yet (genesis chain verified in your browser)."
      : `Chain OK — ${result.activeCount} entries${result.withdrawnCount ? `, ${result.withdrawnCount} withdrawn` : ""} verified by you in this browser (no server check needed).`;
    headEl.textContent = `Chain head: ${result.head}`;
    renderItems(result.items);
  } catch (error) {
    statusEl.className = "status fail";
    statusEl.textContent = `Could not load or verify logs: ${error.message}`;
  }
}

reverifyBtn.addEventListener("click", loadAndVerify);
loadAndVerify();
