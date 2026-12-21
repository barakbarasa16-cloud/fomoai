import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const server = readFileSync("server-payments.js", "utf8");
const pricing = readFileSync("public/pricing.html", "utf8");
const admin = readFileSync("public/admin.html", "utf8");

test("Stripe webhook receives raw body before JSON parsing", () => {
  const raw = server.indexOf('app.use("/api/stripe/webhook",express.raw({type:"application/json"}));');
  const json = server.indexOf("app.use(express.json());");
  assert.ok(raw >= 0 && json > raw, "raw webhook middleware must run before express.json()");
  assert.match(server, /app\.post\("\/api\/stripe\/webhook",\(req,res\)=>/);
});

test("card and PayPal checkout require enabled methods", () => {
  assert.match(server, /readAccounts\(\)\.stripe\.enabled/);
  assert.match(server, /readAccounts\(\)\.paypal\.enabled/);
  assert.match(pricing, /Pay by card \(Visa \/ Mastercard\)/);
});

test("manual bank and crypto transfers require enabled accounts and unique references", () => {
  assert.match(server, /readAccounts\(\)\[method\]\?\.enabled/);
  assert.match(server, /SELECT id FROM payments WHERE provider=\? AND external_id=\?/);
  for (const method of ["bank", "binance", "crypto", "mpesa", "airtel"]) {
    assert.ok(server.includes('"'+method+'"'), "missing manual method "+method);
  }
});

test("manual payments remain pending until admin approval", () => {
  assert.match(server, /"manual_pending"/);
  assert.match(server, /manual-payments\/:id\/approve/);
  assert.match(server, /manual-payments\/:id\/reject/);
});

test("Airtel Money is configurable and visible in checkout and admin", () => {
  assert.match(server, /airtel:\{enabled:false,label:"Airtel Money"/);
  assert.match(server, /allowed=\[[^\]]*"airtel"[^\]]*\]\.includes\(method\)/);
  assert.match(pricing, /Pay with Airtel Money/);
  assert.match(admin, /airtel_enabled/);
  assert.match(admin, /value="airtel"/);
});
