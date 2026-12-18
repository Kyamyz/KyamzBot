import fs from "node:fs/promises";
import crypto from "node:crypto";
import { isIP } from "node:net";
import { Client } from "ssh2";
import config from "../config.js";

function fingerprint(key) {
  return "SHA256:" + crypto.createHash("sha256").update(key).digest("base64").replace(/=+$/, "");
}

function parseReport(output) {
  return Object.fromEntries(
    output.split("\n").filter((line) => /^[A-Z_]+=/.test(line)).map((line) => {
      const index = line.indexOf("=");
      return [line.slice(0, index), line.slice(index + 1)];
    })
  );
}

export async function runPreflight({ ip, domain, ram, version, onProgress = () => {} }) {
  if (!isIP(String(ip || ""))) throw new Error("Alamat IP VPS tidak valid.");
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(String(domain || ""))) throw new Error("Domain panel tidak valid.");
  if (!config.ssh.privateKeyPath) throw new Error("SSH_PRIVATE_KEY_PATH belum diatur.");
  if (!/^SHA256:[A-Za-z0-9+/]{43}$/.test(config.ssh.fingerprint)) {
    throw new Error("SSH_HOST_FINGERPRINT harus berupa fingerprint SHA256 OpenSSH yang valid.");
  }
  if (!Number.isInteger(Number(ram)) || Number(ram) < 1 || Number(ram) > 2048) throw new Error("RAM VPS harus berupa angka 1-2048 GB.");
  if (!["1", "2"].includes(String(version))) throw new Error("Versi Panel tidak valid.");

  // lstat() checks the path itself, so a symlink cannot redirect the bot to
  // an unexpected file. Keep the accepted key small to avoid reading arbitrary
  // large files into memory from a misconfigured path.
  const keyStat = await fs.lstat(config.ssh.privateKeyPath);
  if (keyStat.isSymbolicLink() || !keyStat.isFile()) {
    throw new Error("SSH_PRIVATE_KEY_PATH harus menunjuk langsung ke file private key biasa (bukan symlink).");
  }
  if (keyStat.size < 1 || keyStat.size > 1024 * 1024) {
    throw new Error("Ukuran SSH private key tidak valid (maksimal 1 MiB).");
  }
  if ((keyStat.mode & 0o077) !== 0) {
    throw new Error("Permission private key terlalu terbuka. Jalankan chmod 600 pada file SSH key.");
  }
  if (!Number.isInteger(config.ssh.port) || config.ssh.port < 1 || config.ssh.port > 65535) {
    throw new Error("SSH_PORT harus berupa angka 1-65535.");
  }
  const requestedRamMB = Number(ram) * 1024;
  const privateKey = await fs.readFile(config.ssh.privateKeyPath);
  const conn = new Client();

  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => finish(new Error("Timeout saat menghubungi VPS melalui SSH.")), config.ssh.readyTimeout + 5000);
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      conn.end();
      error ? reject(error) : resolve(value);
    };

    conn.on("ready", () => {
      onProgress("SSH tersambung dan fingerprint host terverifikasi. Memeriksa spesifikasi VPS...");
      const script = [
        "set -eu",
        "test \"$(id -u)\" = 0 || { echo 'ERROR=SSH user harus root'; exit 11; }",
        "test -r /etc/os-release || { echo 'ERROR=OS tidak dikenali'; exit 10; }",
        ". /etc/os-release",
        "echo \"OS_ID=$ID\"",
        "echo \"OS_VERSION=$VERSION_ID\"",
        "echo \"ARCH=$(dpkg --print-architecture 2>/dev/null || uname -m)\"",
        "echo \"RAM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)\"",
        "echo \"DISK_KB=$(df -Pk / | awk 'NR==2 {print $4}')\"",
        "echo \"VIRT=$(systemd-detect-virt 2>/dev/null || echo unknown)\"",
        "echo \"HOSTNAME=$(hostname)\"",
        "DNS_ADDRESSES=$(getent ahosts '" + domain + "' 2>/dev/null | awk '{print $1}' | sort -u | paste -sd, - || true)",
        "echo \"DNS_ADDRESSES=${DNS_ADDRESSES:-unresolved}\"",
        "if printf '%s\\n' \"$DNS_ADDRESSES\" | tr ',' '\\n' | grep -Fxq '" + ip + "'; then echo 'IP_MATCHES_DNS=yes'; else echo 'IP_MATCHES_DNS=no'; fi",
        "for service in nginx mariadb mysql redis-server docker wings; do if systemctl is-active --quiet \"$service\" 2>/dev/null; then echo \"SERVICE_${service}=active\"; else echo \"SERVICE_${service}=inactive\"; fi; done",
        "if command -v ss >/dev/null 2>&1; then echo \"LISTENING_PORTS=$(ss -H -lnt | awk '{print $4}' | sed 's/.*://' | sort -nu | paste -sd, -)\"; else echo 'LISTENING_PORTS=unknown'; fi",
        "if [ -d /var/www/pterodactyl ]; then echo 'EXISTING_PANEL=yes'; else echo 'EXISTING_PANEL=no'; fi",
        "if command -v docker >/dev/null 2>&1; then echo 'DOCKER=installed'; else echo 'DOCKER=missing'; fi",
        "if command -v systemctl >/dev/null 2>&1; then echo 'SYSTEMD=yes'; else echo 'SYSTEMD=no'; fi",
        "echo 'PREFLIGHT=complete'"
      ].join("; ");

      conn.exec(script, (err, stream) => {
        if (err) return finish(err);
        let output = "";
        let errorOutput = "";
        stream.on("data", (chunk) => { output += chunk.toString(); });
        stream.stderr.on("data", (chunk) => { errorOutput += chunk.toString(); });
        stream.on("close", (code) => {
          if (code !== 0) return finish(new Error(errorOutput || output || "Preflight gagal dengan exit code " + code));
          const report = parseReport(output);
          const distro = report.OS_ID;
          const release = report.OS_VERSION;
          const arch = report.ARCH;
          const supported = String(version) === "2"
            ? ((distro === "ubuntu" && ["22.04", "24.04", "26.04"].includes(release)) ||
               (distro === "debian" && ["12", "13"].includes(release)))
            : ((distro === "ubuntu" && ["22.04", "24.04"].includes(release)) ||
               (distro === "debian" && ["11", "12", "13"].includes(release)));
          if (!supported) {
            return finish(new Error("OS " + distro + " " + release + " belum masuk matriks dukungan installer Panel v" + version + "."));
          }
          if (report.IP_MATCHES_DNS !== "yes") {
            return finish(new Error("Domain belum mengarah ke IP VPS ini. Pastikan DNS A/AAAA sudah propagasi sebelum melanjutkan."));
          }
          if (!["amd64", "arm64", "x86_64", "aarch64"].includes(arch)) {
            return finish(new Error("Arsitektur VPS tidak didukung: " + arch));
          }
          const actualRamMB = Number(report.RAM_MB || 0);
          const disk = Number(report.DISK_KB || 0);
          if (actualRamMB && actualRamMB < 2048) return finish(new Error("RAM VPS minimal 2 GB; terdeteksi " + actualRamMB + " MB."));
          if (actualRamMB && actualRamMB < requestedRamMB * 0.9) {
            return finish(new Error("RAM aktual VPS lebih kecil dari input " + ram + " GB. Terdeteksi " + actualRamMB + " MB."));
          }
          if (disk && disk < 10 * 1024 * 1024) return finish(new Error("Ruang kosong partisi / minimal 10 GB; preflight menemukan kurang dari itu."));
          if (report.SYSTEMD !== "yes") return finish(new Error("systemd tidak ditemukan; VPS tidak cocok untuk instalasi native ini."));
          if (report.EXISTING_PANEL === "yes") return finish(new Error("Direktori /var/www/pterodactyl sudah ada. Demi keamanan, installer menolak menimpa instalasi lama."));
          onProgress("Pemeriksaan spesifikasi VPS selesai.");
          finish(null, {
            status: "preflight_passed",
            version: String(version),
            domain,
            report,
            warnings: [
              "Belum ada paket atau konfigurasi sistem yang diubah.",
              "Wings, node, allocation, SSL, dan import Egg belum dipasang oleh tahap ini."
            ]
          });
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
