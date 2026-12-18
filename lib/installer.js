import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { Client } from "ssh2";
import config from "../config.js";

function fingerprint(key) {
  return "SHA256:" + crypto.createHash("sha256").update(key).digest("base64").replace(/=+$/, "");
}

export async function runPreflight({ ip, domain, version, onProgress }) {
  if (!config.ssh.privateKeyPath) throw new Error("SSH_PRIVATE_KEY_PATH belum diatur.");
  if (!config.ssh.fingerprint) throw new Error("SSH_HOST_FINGERPRINT wajib diisi untuk verifikasi host.");
  const privateKey = await fs.readFile(config.ssh.privateKeyPath);
  const conn = new Client();

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      conn.end();
      error ? reject(error) : resolve(value);
    };

    conn.on("ready", () => {
      onProgress("SSH tersambung; fingerprint host cocok.");
      const script = "set -eu; " +
        "test -r /etc/os-release || { echo 'OS tidak dikenali'; exit 10; }; " +
        ". /etc/os-release; " +
        "printf 'OS=%s VERSION=%s\\n' \"$ID\" \"$VERSION_ID\"; " +
        "command -v systemctl >/dev/null; command -v curl >/dev/null; " +
        "df -h / | tail -n 1; free -h | head -n 2; " +
        "printf 'DOMAIN=" + domain.replace(/[^a-zA-Z0-9.-]/g, "") + "\\n';";
      conn.exec(script, (err, stream) => {
        if (err) return finish(err);
        let output = "";
        let errorOutput = "";
        stream.on("data", (chunk) => { output += chunk.toString(); });
        stream.stderr.on("data", (chunk) => { errorOutput += chunk.toString(); });
        stream.on("close", (code) => {
          if (code !== 0) return finish(new Error(errorOutput || "Preflight gagal dengan exit code " + code));
          const supported = /OS=ubuntu VERSION=(22\\.04|24\\.04)/.test(output);
          if (!supported) return finish(new Error("Preflight hanya mengizinkan Ubuntu 22.04/24.04. Output: " + output.slice(0, 1200)));
          onProgress("Preflight Ubuntu berhasil. Belum ada perubahan sistem yang dilakukan.");
          finish(null, { output, version, status: "preflight_only" });
        });
      });
    }).on("error", (error) => finish(error));

    conn.connect({
      host: ip,
      port: config.ssh.port,
      username: config.ssh.username,
      privateKey,
      readyTimeout: config.ssh.readyTimeout,
      hostVerifier: (key) => fingerprint(key) === config.ssh.fingerprint
    });
  });
}
