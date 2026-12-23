import { connect, createServer } from "node:net";

createServer((client) => {
  const upstream = connect(3000, "backend");
  client.pipe(upstream).pipe(client);
  client.on("error", () => upstream.destroy());
  upstream.on("error", () => client.destroy());
}).listen(3000);
