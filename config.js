import "dotenv/config";

const csv = (value = "") => value.split(",").map((item) => item.trim()).filter(Boolean);
const ownerIds = csv(process.env.OWNER_IDS)
  .filter((value) => /^\d+$/.test(value))
  .map(Number)
  .filter((value) => Number.isSafeInteger(value) && value > 0);

const sshPort = Number(process.env.SSH_PORT || 22);
const readyTimeout = Number(process.env.SSH_READY_TIMEOUT || 20000);
const sshUsername = process.env.SSH_USERNAME || "root";

if (!Number.isInteger(sshPort) || sshPort < 1 || sshPort > 65535) {
  throw new Error("SSH_PORT harus berupa angka 1-65535.");
}
if (!Number.isInteger(readyTimeout) || readyTimeout < 5000 || readyTimeout > 120000) {
  throw new Error("SSH_READY_TIMEOUT harus berupa angka 5000-120000 milidetik.");
}
if (!/^[a-z_][a-z0-9_-]{0,31}$/i.test(sshUsername)) {
  throw new Error("SSH_USERNAME tidak valid.");
}

export default Object.freeze({
  botToken: (process.env.BOT_TOKEN || "").trim(),
  ownerIds,
  ssh: Object.freeze({
    username: sshUsername,
    port: sshPort,
    privateKeyPath: process.env.SSH_PRIVATE_KEY_PATH || "",
    fingerprint: process.env.SSH_HOST_FINGERPRINT || "",
    readyTimeout
  }),
  databasePath: new URL("./database/users.json", import.meta.url)
});
