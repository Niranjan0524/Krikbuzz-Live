import { createApp } from "./app.js";
const app = await createApp();
app.server.listen(Number(process.env.PORT || 3000), "0.0.0.0", () =>
  console.log("Krikbuzz Live listening on port", app.server.address().port),
);
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, async () => {
    await app.close();
    process.exit();
  });
