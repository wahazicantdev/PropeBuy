// ── SET REAL WEIGHTS ON DEMO AND EVAL PRODUCTS (11-30) ─────
// The 11-26 migration gave every product 1 kg. This gives each demo and
// evaluation product a realistic weight, so the delivery fee caps
// (config/delivery.js) make sense on the live site.
//   - Only products of demo sellers (@demo.com) and evaluation vendors
//     (vendorNN.eval@propebuy.test) that still weigh exactly 1 kg
//   - Weight comes from the item type in catalog.data.js, or from the
//     size in the name for food and toiletries ("Rice 5kg", "Soap 135g")
//   - Delivery fees are not changed: they were capped at ₱30 for 1 kg,
//     and a heavier item only raises the cap
// Products a seller weighed themselves (anything not 1 kg) are skipped.
//
// Usage (in backend/):
//   npm run setWeights            dry run, prints what it would set
//   npm run setWeights -- --apply really does it
// House Prisma client — loads env.js automatically on import
import prisma from "../src/config/prismaClient.js";
import { CATALOG } from "./catalog.data.js";
import { MAX_WEIGHT_KG } from "../src/config/delivery.js";

const APPLY = process.argv.includes("--apply");

// Typical weight per drawing type, in kg, packaging included
const TYPE_KG = {
  tin: 0.2, jar: 0.4, sack: 1, sticks: 0.25, bottle: 1, chipbag: 0.3, noodles: 0.5, eggs: 0.8,
  shirt: 0.2, tank: 0.15, hoodie: 0.6, polo: 0.25, shorts: 0.25, pants: 0.5, dress: 0.3, cap: 0.15,
  socks: 0.15, slippers: 0.4, basket: 1, bin: 1.5, hanger: 0.4, broom: 0.5, dustpan: 0.4, pail: 0.8,
  plates: 2.5, mug: 0.4, pot: 1.5, pillow: 0.8, mat: 1, clock: 0.8, candle: 0.4, towel: 0.5, roll: 0.3,
  chair: 3, soap: 0.15, sponge: 0.1, coil: 0.3, spoon: 0.2, tube: 0.15, toothbrush: 0.05, pump: 0.3,
  comb: 0.1, box: 0.3, pills: 0.1, small: 0.1, nailcutter: 0.05, razor: 0.1, fan: 1, cable: 0.1,
  bulb: 0.15, charger: 0.15, earphones: 0.1, headphones: 0.3, device: 0.3, flashlight: 0.2,
  batteries: 0.1, speaker: 0.5, mouse: 0.1, appliance: 1.5, ringlight: 0.8, racket: 0.4, lights: 0.3,
  gauge: 0.1, gloves: 0.15, toolset: 1.5,
};

// Types where a size in the name is the contents (not capacity, like "Bin 60L")
const SIZE_IN_NAME = new Set(["tin", "jar", "sack", "bottle", "chipbag", "noodles", "tube", "pump", "soap", "small"]);
// Container weight added to the contents
const PACKAGING_KG = { tin: 0.05, jar: 0.2, bottle: 0.1 };

// Items far from their type's usual weight
const SPECIAL_KG = {
  "Fresh Eggs Large (30s tray)": 1.9, "Salted Eggs (6s)": 0.45,
  "Plastic Storage Bin 30L": 2, "Plastic Storage Bin 60L": 3, "Food Container Set (3s)": 0.6, "Lunch Box 2-Layer": 0.5,
  "Plastic Pail 20L": 1.2, "Plastic Basin 40cm": 0.6, "Plastic Tabo (Dipper) - Blue": 0.15, "Plastic Tabo (Dipper) - Pink": 0.15,
  "Cast Iron Skillet 20cm": 2.5, "Banig (Woven Mat)": 1.5, "Abaca Placemats (4s)": 0.4, "Pillowcase Set (2s)": 0.3,
  "Face Towel Set (3s)": 0.3, "Kitchen Towel Set (3s)": 0.3, "Velvet Hanger Set (10s)": 0.6,
  "Stand Fan 16-inch": 4, "Mini Desk Fan": 0.5, "USB Clip Fan": 0.3, "Party Speaker with Lights": 4,
  "Computer Keyboard": 0.6, "Portable Radio": 0.5, "Power Bank 20000mAh": 0.45, "Webcam 1080p": 0.2,
  "Clear Phone Case": 0.05, "Shockproof Phone Case": 0.08, "Tempered Glass Screen Protector": 0.05,
  "USB Flash Drive 32GB": 0.03, "Memory Card 64GB": 0.02, "Rice Cooker 1L": 2, "Electric Kettle 1.7L": 1.2,
  "Flat Iron (Plantsa)": 1.2, "Hair Dryer": 0.6, "Phone Tripod Stand": 0.4,
  "Car Battery 12V": 12, "Portable Tire Inflator": 1, "Dashboard Camera": 0.3, "Socket Wrench Set 40pcs": 2.5,
  "Screwdriver Set (6s)": 0.6, "Tire Repair Kit": 0.8, "Microfiber Drying Towel Large": 0.3,
  "Cotton Balls (100s)": 0.1, "Polvoron Pack (12s)": 0.3, "Piaya (10s)": 0.4,
};

// Weight by category for names not in the catalog (older starter names)
const CATEGORY_KG = {
  "Food and Packaged Goods": 0.5, "Clothing and Apparel": 0.3, "Home and Living": 1, "Health and Beauty": 0.3,
  "Electronics and Gadgets": 0.5, "Automotive Supplies": 1, "School Supplies": 0.3, Others: 0.3,
};

// name -> drawing type, from the catalog
const TYPE_OF = new Map();
for (const bases of Object.values(CATALOG)) for (const b of bases) for (const [name] of b.items) TYPE_OF.set(name, b.art);

// Contents read from the name: "5kg", "155g", "370ml", "1L", "1.5 L"
const sizeFromName = (name) => {
  const m = name.match(/(\d+(?:\.\d+)?)\s?(kg|g|ml|l)\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  return unit === "kg" || unit === "l" ? n : n / 1000;
};

// Best weight guess for one product, rounded to 0.01 kg
const weightFor = (name, category) => {
  let kg;
  if (SPECIAL_KG[name]) kg = SPECIAL_KG[name];
  else {
    const type = TYPE_OF.get(name);
    const size = type && SIZE_IN_NAME.has(type) ? sizeFromName(name) : null;
    if (size) kg = size + (PACKAGING_KG[type] ?? 0.05);
    else if (type) kg = TYPE_KG[type] ?? CATEGORY_KG[category] ?? 0.5;
    else kg = sizeFromName(name) ?? CATEGORY_KG[category] ?? 0.5;
  }
  return Math.min(MAX_WEIGHT_KG, Math.max(0.01, Math.round(kg * 100) / 100));
};

const main = async () => {
  const products = await prisma.product.findMany({
    where: {
      weightKg: 1,
      seller: { OR: [{ email: { endsWith: "@demo.com" } }, { email: { startsWith: "vendor", endsWith: ".eval@propebuy.test" } }] },
    },
    select: { id: true, name: true, category: { select: { name: true } } },
    orderBy: { id: "asc" },
  });
  console.log(`${products.length} demo or eval product(s) still at 1 kg. ${APPLY ? "APPLYING" : "Dry run (add --apply to change things)"}\n`);

  let changed = 0;
  for (const p of products) {
    const kg = weightFor(p.name, p.category?.name);
    if (kg === 1) continue; // already right
    console.log(`#${p.id} ${p.name}: ${kg} kg`);
    if (APPLY) await prisma.product.update({ where: { id: p.id }, data: { weightKg: kg } });
    changed++;
  }
  console.log(`\n${changed} product(s) ${APPLY ? "updated" : "would be updated"}. Delivery fees unchanged.`);
};

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
