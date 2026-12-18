import "dotenv/config";

const csv = (value = "") => value.split(",").map((item) => item.trim()).filter(Boolean);

export default Object.freeze({
  botToken: process.env.BOT_TOKEN || "",
  ownerIds: csv(process.env.OWNER_IDS).map(Number).filter(Number.isSafeInteger),
  ssh: Object.freeze({
    username: process.env.SSH_USERNAME || "root",
    port: Number(process.env.SSH_PORT || 22),
    privateKeyPath: process.env.SSH_PRIVATE_KEY_PATH || "",
    fingerprint: process.env.SSH_HOST_FINGERPRINT || "",
    readyTimeout: Number(process.env.SSH_READY_TIMEOUT || 20000)
  }),
  databasePath: new URL("./database/users.json", import.meta.url)
});
