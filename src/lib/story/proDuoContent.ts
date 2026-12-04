/**
 * Canonical content definitions for the **Baggage Claims Pro Duo (Unit A + Unit B)** flagship
 * showcase across Stages 01–07 (`concept/*`, `design/*`, `prototype/*`, `production/*`,
 * `marketing/*`, `sales/*`), bidirectional traceability (`A-*`/`B-*` BOM ↔ Requirements ↔ Tests),
 * and the public `/welcome` showcase.
 *
 * Pure data + schema-aligned builders with zero database or network side effects so both DB
 * bootstrap (`seedProDuoShowcase.ts`) and unit tests (`proDuoContent.test.ts`) share one source.
 */
import type { StoryPartKey } from "./parts";

/** Structured row shape ready for idempotent upsert into Shipwright `items`. */
export interface ProDuoSeedRow {
  section: string;
  title: string;
  body: string;
  status: string;
  data: Record<string, unknown>;
}

/** Traceability mapping between a Pro Duo requirement key, BOM refs (`A-*`/`B-*`), and test keys. */
export interface ProDuoTraceLink {
  requirementKey: string;
  partRefs: string[];
  testKeys: string[];
  reason: string;
}

export const PRO_DUO_SUPPLIER_MAP: Readonly<Record<string, string>> = {
  "A-U1": "SEEED",
  "A-M1": "ADAFRUIT",
  "A-M2": "DIGIKEY",
  "A-M3": "DIGIKEY",
  "A-M4": "DIGIKEY",
  "A-M5": "ADAFRUIT",
  "A-M6": "DIGIKEY",
  "A-ENC1": "SNAPMAKER",
  "B-U1": "SEEED",
  "B-M1": "DIGIKEY",
  "B-M2": "DIGIKEY",
  "B-M3": "DIGIKEY",
  "B-M4": "DIGIKEY",
  "B-ENC1": "SNAPMAKER",
};

/** Stage 01 Concept Story upgrades across all nine chapters (`concept/story`). */
export const PRO_DUO_STORY_UPDATES: Readonly<Record<StoryPartKey, { body: string; position?: string; examples?: Array<{ text: string; context: string }> }>> = {
  pitch: {
    body: `**Baggage Claims Pro Duo** is a synchronized **two-unit travel comedy hardware pair** that gives both your cabin roller and your checked suitcase a shared personality:

- **Unit A — Carry-On Pro (96 × 50 × 30 mm)**: saddles cleanly beneath your carry-on's telescoping handle with an Interlink FSR 408 grip strip, LSM6DS3 6-axis IMU, Seeed XIAO ESP32S3, MAX98357A 3.2 W Class-D amp, 40 mm 3 W cavity speaker, and a cabin-legal 3.7 V 1000 mAh Li-Po cell (3.7 Wh).
- **Unit B — Baggage Tag Sidekick (62 × 92 × 12.8 mm)**: rides your checked suitcase or strap loop with a XIAO nRF52840 Sense (onboard IMU + BLE 5.0), WT588F02B-8S voice synthesizer, 20 mm mylar speaker, braided steel cable eyelet, and an IATA-compliant parallel 2×CR2032 battery bay (0.14 g Li-metal, UL 4200A captive M2 screw).

When bags are within BLE 5.0 range at check-in, security, or the carousel, Unit A and Unit B swap call-and-response banter—Turning travel friction into an instant, shareable comedy duo.`,
  },
  origin: {
    body: `It started as a joke with a business attached. The owner's first note asked for "a quick gag and potential quick buck": a device on luggage that provides "the comedic relief of all the airport luggage moments of absurdity."

That spark rapidly evolved through three hardware revisions inside Shipwright and Hardware Studio:

1. **MK1 Rev A**: Single 3×AA PETG hockey-puck proof-of-concept with DFPlayer Mini + MPU-6050.
2. **MK1 Rev D (62 × 92 × 12.8 mm)**: Refined Heritage Saddle luggage tag with coin-cell door (UL 4200A M2 screw) and PETG/TPU multi-toolhead plates.
3. **Pro Duo (Unit A + Unit B)**: Recognizing travelers carry two bags through every airport bottleneck, we paired the slim Rev D Heritage Saddle Tag (**Unit B**) over BLE 5.0 with a high-output **Carry-On Pro Handle Pod (Unit A, 96 × 50 × 30 mm)** so both bags react—and heckles pass between them.`,
  },
  how: {
    body: `Clip **Unit A (Carry-On Pro)** beneath your cabin handle and latch **Unit B (Baggage Tag Sidekick)** onto your checked suitcase via its braided stainless steel loop.

| Unit | Core Silicon & Sensors | Audio & Power | Enclosure | Role in the Duo |
| :--- | :--- | :--- | :--- | :--- |
| **Unit A — Carry-On Pro** | XIAO ESP32S3 + FSR 408 handle grip + LSM6DS3 I2C IMU | MAX98357A 3.2W Class-D amp + 40mm 3W speaker + 3.7V 1000mAh Li-Po | 96 × 50 × 30 mm Heritage Saddle Handle Pod (carryon_pro_pod.stl) | Scans BLE 5.0 advertising beacons from Unit B, detects grip squeeze & lift weight, delivers rich 3W main-character lines |
| **Unit B — Baggage Tag Sidekick** | XIAO nRF52840 Sense (onboard IMU + PDM mic + BLE 5.0) | WT588F02B-8S UART voice + 20mm 0.5W speaker + 2×CR2032 (<0.3g Li-metal) | 62 × 92 × 12.8 mm Heritage Saddle Rev D Tag (revd_heritage_tag.stl) | Broadcasts impact, conveyor tumble & carousel telemetry; swaps witty comebacks when paired with Unit A |

A cooldown governor keeps timing tight—at most one trigger per travel phase and never nagging on quiet flights.`,
  },
  why: {
    body: `Every airport trip generates universal comedy—the overweight check-in scale, the overhead bin squeeze, the conveyor dump, and the 2 a.m. baggage carousel. **Baggage Claims Pro Duo** captures both sides of that journey in hardware designed with realistic regulatory boundaries:

- **Airline Compliance Split by Bag Type**: Carry-on Unit A uses a single 3.7 Wh Li-Po cell well below FAA/IATA cabin limits (100 Wh), while checked Unit B uses parallel CR2032 lithium coin cells totaling 0.14 g lithium metal (under the 0.3 g / button-cell exclusion threshold) behind a captive UL 4200A M2 screw door.
- **Higher Perceived Value via Two-Unit Banter**: Two hardware devices talking back and forth at the carousel doubles the visual & audio punchline for organic short-form clips while consolidating enclosure production onto 4-toolhead Snapmaker U1 PETG/TPU runs.`,
  },
  who: {
    body: `- **Frequent flyers (25–45)** checking one suitcase and rolling a carry-on who want personality—and comic relief—at every baggage claim carousel.
- **Gag-gift & Secret Santa shoppers** upgrading from single-trick novelties to a coordinated two-piece hardware set that demonstrates itself straight out of the box.
- **Travel content creators** filming genuine airport reactions as Unit A and Unit B argue about who had the worse flight.
- **Specialty luggage & airport retail buyers** stocking counter-demo units where pressing the FSR handle grip wakes both the Handle Pod and Sidekick Tag.`,
  },
  positioning: {
    position: "Two-unit conversational comedy hardware—not a silent tracker.",
    body: `**Positioning statement:** For frequent travelers and novelty gift buyers who want unforgettable travel humor, **Baggage Claims Pro Duo** is a synchronized Carry-On Pod + Checked Baggage Tag duo whose BLE 5.0 call-and-response banter turns baggage handling chaos into live comedy—unlike silent Bluetooth trackers or one-note noise keychains.

- **Hero SKU**: Baggage Claims Pro Duo Bundle (Unit A Carry-On Pro + Unit B Heritage Saddle Tag).
- **Material Aesthetic**: Heritage Saddle (#C48341), Luggage Charcoal (#2B2A29), Signal Orange (#E05A10).`,
  },
  voice: {
    body: `Both units speak in first-person luggage persona—never corporate copy. **Unit A (Carry-On Pro)** is the dramatic drama-king rolling upstairs in the cabin; **Unit B (Baggage Tag Sidekick)** is the streetwise veteran surviving the cargo hold.`,
    examples: [
      { context: "Unit A + Unit B reunite on carousel (BLE RSSI > -68 dBm)", text: "Unit A: 'Where have you BEEN?!' → Unit B: 'Do NOT ask about Terminal C, just hold me.'" },
      { context: "Unit A FSR 408 handle grip squeezed hard at gate", text: "Easy on the telescoping handle, pal—my ESP32S3 is sweating through two firmware loops." },
      { context: "Unit B LSM6DS3 high-G conveyor impact", text: "OW! Tell the ramp agent my bayonet door is rated PETG, not vibranium." },
      { context: "Unit A check-in scale hold", text: "62 pounds? Half of that is duty-free snacks and poor packing decisions." },
    ],
  },
  open: {
    body: `**Resolved in Pro Duo Architecture:**
- **Dual-unit CAD**: Unit A (96 × 50 × 30 mm, 26.9 g) and Unit B (62 × 92 × 12.8 mm, 21.7 g) both verify at **0 volumetric collisions** inside Snapmaker U1 multi-material plates.
- **Zero-ERC Schematic**: All 14 BOM parts and 26 wires (17 on Unit A, 9 on Unit B) pass Shipwright ERC with 0 electrical errors.
- **Battery Split**: Unit A uses cabin-legal 3.7 V 1000 mAh Li-Po (JST-PH); Unit B uses IATA-compliant dual CR2032 behind a UL 4200A captive screw.

**Next validation items:**
- Complete 5-set EVT-1 bench build and BLE 5.0 range verification (>= 10 m open baggage-claim line of sight).
- Record final studio voice-pack wav banks for MAX98357A (16-bit/22kHz I2S) and WT588F02B-8S (8 MB flash).`,
  },
  gate: {
    body: `**EVT-1 Validation Gate**: Build 5 complete Pro Duo sets (~$215 parts + Snapmaker U1 PETG/TPU filament) for hallway drop testing, carousel BLE reconnection timing, SPL audio clarity checks (>= 78 dB @ 1 m on Unit A), and unbranded reaction filming before committing batch-100 tooling or Kickstarter prep.`,
  },
};

/** Concept brief row body upgrades for `concept/brief`. */
export const PRO_DUO_BRIEF_UPDATES: readonly { title: string; body: string; status: string }[] = [
  {
    title: "Vision",
    body: "Give both bags a shared voice: Unit A (Carry-On Pro Handle Pod) and Unit B (Baggage Tag Sidekick) trade BLE 5.0 banter before gate-check and upon carousel reunion.",
    status: "done",
  },
  {
    title: "Who it is for",
    body: "Frequent flyers carrying both a roller and checked bag, gag-gift buyers wanting an immediate two-piece laugh, travel creators filming airport comedy, and specialty travel shops.",
    status: "done",
  },
  {
    title: "Claimed moats",
    body: "Dual-unit BLE 5.0 banter protocol; ergonomic Carry-On Pro handle saddle + FSR 408 grip sensor; Heritage Saddle multi-toolhead PETG/TPU aesthetics; airline-compliant battery split.",
    status: "open",
  },
  {
    title: "The ask and the gate",
    body: "Build 5 complete EVT-1 Pro Duo sets (~$215 parts + Snapmaker U1 filament), verify 0-ERC wiring & BLE banter handoff at 10 m range, then film carousel reunion clips before committing Kickstarter pilot funds.",
    status: "open",
  },
];

/** Press release & FAQ rows in Stage 01 (`concept/press`, `concept/faq`). */
export const PRO_DUO_CONCEPT_EXTRAS: readonly ProDuoSeedRow[] = [
  {
    section: "concept/press",
    title: "Launch Press Release — Baggage Claims Pro Duo: Two Bags, One Sarcastic Reunion",
    status: "reviewed",
    body: `FOR IMMEDIATE RELEASE — **Baggage Claims Pro Duo** pairs the **Carry-On Pro Handle Pod (96 × 50 × 30 mm)** with the **Heritage Saddle Baggage Tag Sidekick (62 × 92 × 12.8 mm)** so your carry-on and checked suitcase heckle the trip together. Featuring tactile grip sensing, 6-axis motion classification, 3.2 W Class-D audio upstairs, and coin-cell checked-bag compliance downstairs, Pro Duo turns baggage handling delays into comedy.`,
    data: { unitPair: ["Unit A Carry-On Pro", "Unit B Baggage Tag Sidekick"] },
  },
  {
    section: "concept/faq",
    title: "How do Unit A and Unit B talk to each other at the airport?",
    status: "reviewed",
    body: "Unit A (XIAO ESP32S3) scans low-duty BLE 5.0 advertising packets emitted by Unit B (XIAO nRF52840 Sense). When the bags separate at check-in or reunite on the carousel, both units trigger synchronized call-and-response voice lines.",
    data: {},
  },
  {
    section: "concept/faq",
    title: "Why does Unit A use a 3.7V Li-Po while Unit B uses coin cells?",
    status: "reviewed",
    body: "Carry-On bags stay in the cabin where a 1000 mAh Li-Po (3.7 Wh) is cabin-legal under FAA/IATA rules and powers the 3.2 W Class-D amplifier. Checked bags require strict lithium restrictions, so Unit B runs on parallel CR2032 cells (`0.14 g` Li-metal) behind a captive UL 4200A M2 screw.",
    data: {},
  },
  {
    section: "concept/faq",
    title: "Does Unit B meet UL 4200A coin-cell safety requirements?",
    status: "reviewed",
    body: "Yes. Unit B's bayonet battery door secures with a captive M2 machine screw requiring a tool to open, paired with an internal retaining rib against accidental ejection on impact.",
    data: {},
  },
];

/** Stage 03 Engineering Requirements (`design/requirements`) mapped 1:1 to `A-*`/`B-*` BOM & tests. */
export const PRO_DUO_REQUIREMENTS: readonly ProDuoSeedRow[] = [
  {
    section: "design/requirements",
    title: "BLE 5.0 Duo Banter Handshake",
    body: "Unit A ESP32S3 detects Unit B nRF52840 advertising frame within 3 s at 10 m line-of-sight and plays coordinated reunion banter.",
    status: "in progress",
    data: {
      key: "req-duo-ble",
      trigger: "BLE 5.0 RSSI >= -75 dBm after separation window",
      response: "Unit A triggers reunion cue; Unit B replies within 1.2 s",
      minutes: 20,
    },
  },
  {
    section: "design/requirements",
    title: "Carry-On Handle Grip Force Classification",
    body: "Interlink FSR 408 divider on A-U1 D0 distinguishes light carry from stressed overhead-bin shove without false triggers at rest.",
    status: "open",
    data: {
      key: "req-duo-grip",
      trigger: "FSR 408 analog voltage > 2.1 V on D0 + IMU lift delta",
      response: "Plays grip/scale heckle through Unit A MAX98357A",
      minutes: 15,
    },
  },
  {
    section: "design/requirements",
    title: "Unit A 3.2W Class-D Concourse Audio Clarity",
    body: "MAX98357A I2S amplifier and 40mm 3W cavity speaker reach >= 78 dBA at 1 m on 3.7V Li-Po without brownout reset.",
    status: "open",
    data: {
      key: "req-duo-audio-a",
      trigger: "I2S BCLK (D1) + LRC (D2) speech buffer active",
      response: "Clean >= 78 dBA output with < 3% clipping",
      minutes: 15,
    },
  },
  {
    section: "design/requirements",
    title: "Unit B Compact Voice & Conveyor Impact Detection",
    body: "XIAO nRF52840 onboard IMU detects 8g–14g conveyor impacts and triggers WT588F02B-8S UART voice prompts cleanly.",
    status: "open",
    data: {
      key: "req-duo-audio-b",
      trigger: "nRF52840 IMU >= 8g impact OR UART trigger on D6/D7",
      response: "WT588F02B-8S drives 20mm speaker with zero clipping",
      minutes: 15,
    },
  },
  {
    section: "design/requirements",
    title: "IATA Battery Compliance & UL 4200A Captive Coin Door",
    body: "Unit A cabin Li-Po <= 3.7 Wh with JST-PH polarity keying; Unit B parallel CR2032 <= 0.14 g Li-metal secured by captive M2 screw.",
    status: "open",
    data: {
      key: "req-duo-power-iata",
      trigger: "1 m drop onto concrete + pry torque inspection",
      response: "CR2032 bay stays latched; JST-PH prevents reverse cell plug",
      minutes: 20,
    },
  },
  {
    section: "design/requirements",
    title: "Zero-Collision Snapmaker U1 Multi-Material Fitment",
    body: "Unit A (96x50x30 mm) and Unit B (62x92x12.8 mm) PETG/TPU enclosures fit all 12 PCBA/sensor/battery parts with 0 volumetric collisions.",
    status: "done",
    data: {
      key: "req-duo-cad-fit",
      trigger: "TwinScan CSG kernel fit check & Snapmaker U1 slicing",
      response: "0 collisions on both units; clean screw boss & acoustic grille clearance",
      minutes: 10,
    },
  },
];

/** Stage 04 Acceptance Tests (`prototype/tests`). */
export const PRO_DUO_TESTS: readonly ProDuoSeedRow[] = [
  {
    section: "prototype/tests",
    title: "Duo BLE 5.0 Reunion Handshake Test",
    body: "Move Unit B 12 m away behind a drywall partition for 60 s, return within 8 m, and verify coordinated call-and-response audio.",
    status: "not run",
    data: { key: "test-duo-ble", pass: "Unit A & Unit B swap banter within <= 4.0 s of entering 8 m range on 5/5 trials" },
  },
  {
    section: "prototype/tests",
    title: "FSR 408 Handle Grip Threshold Test",
    body: "Mount Unit A onto telescoping handle, apply 25 N squeeze for 2 s, and log ADC + audio trigger.",
    status: "not run",
    data: { key: "test-duo-grip", pass: "10/10 deliberate grips trigger line; 0 false triggers across 30 min idle roll" },
  },
  {
    section: "prototype/tests",
    title: "Unit A SPL & Supply Stability Test",
    body: "Measure A-weighted SPL at 1 m while playing peak dialogue clip on 3.7 V nominal Li-Po charge.",
    status: "not run",
    data: { key: "test-duo-audio-a", pass: ">= 78 dBA at 1 m and 0 ESP32S3 brownout resets across 20 consecutive clips" },
  },
  {
    section: "prototype/tests",
    title: "Unit B WT588F UART & Mylar Speaker Test",
    body: "Inject simulated 10 g shock pulse and confirm WT588F02B-8S UART playback completes on 3.0 V CR2032 rails.",
    status: "not run",
    data: { key: "test-duo-audio-b", pass: "Full voice clip plays cleanly on D6/D7 trigger with VDD >= 2.65 V" },
  },
  {
    section: "prototype/tests",
    title: "Drop, Pull & UL 4200A Captive Screw Inspection",
    body: "Perform six 1.2 m drops onto plywood and inspect Unit B captive M2 battery cover plus steel loop cable pull.",
    status: "not run",
    data: { key: "test-duo-power-iata", pass: "Zero cell dislodgement, captive M2 screw intact, steel tag loop holds >= 250 N" },
  },
  {
    section: "prototype/tests",
    title: "CSG Zero-Collision & Print Dimensional Check",
    body: "Verify evaluated STL clearance in TwinScan CAD kernel and measure printed shell walls with digital calipers.",
    status: "pass",
    data: { key: "test-duo-cad-fit", pass: "0 CSG collisions on Unit A (96x50x30 mm) and Unit B (62x92x12.8 mm); PCBs seat flush" },
  },
];

/** Stage 04 Named Builds (`prototype/builds`). */
export const PRO_DUO_BUILDS: readonly ProDuoSeedRow[] = [
  {
    section: "prototype/builds",
    title: "EVT-1 Pro Duo Works-Like",
    body: "First end-to-end bench build pairing Unit A Carry-On Pro + Unit B Heritage Saddle Tag for BLE 5.0 banter, 0-ERC wiring, and drop/SPL verification.",
    status: "testing",
    data: {
      key: "build-evt1-duo",
      criteria: [
        { text: "All 26 wires soldered cleanly with 0 ERC errors", met: true },
        { text: "Unit A + Unit B enclosures print cleanly on Snapmaker U1 (0 collisions)", met: true },
        { text: "Pass all 6 Duo BLE, FSR, Audio, and UL 4200A bench tests", met: false },
      ],
      tests: ["test-duo-ble", "test-duo-grip", "test-duo-audio-a", "test-duo-audio-b", "test-duo-power-iata", "test-duo-cad-fit"],
    },
  },
  {
    section: "prototype/builds",
    title: "DVT-1 Heritage Saddle Looks-Like",
    body: "Five identical multi-color Heritage Saddle PETG/TPU sets ready for live airport filming and Kickstarter campaign photography.",
    status: "planned",
    data: {
      key: "build-dvt1-duo",
      criteria: [
        { text: "5 pairs printed in Heritage Saddle + Charcoal PETG/TPU", met: false },
        { text: "Firmware voice packs finalized on ESP32S3 & WT588F02B-8S", met: false },
      ],
      tests: ["test-duo-ble", "test-duo-power-iata", "test-duo-cad-fit"],
    },
  },
];

/** Stage 04 3D Printing Jobs (`prototype/printing`). */
export const PRO_DUO_PRINT_JOBS: readonly ProDuoSeedRow[] = [
  {
    section: "prototype/printing",
    title: "Unit A — Carry-On Pro Shell (PETG + TPU Saddle)",
    body: "Multi-toolhead Heritage Saddle Charcoal PETG upper shell + TPU telescopic-handle vibration saddle (96 x 50 x 30 mm).",
    status: "queued",
    data: {
      material: "PETG + TPU 95A",
      settings: "0.20 mm layer height, 20% gyroid infill, Snapmaker U1 4-toolhead",
      estimate: "26.9 g · 2h 05m",
      fileName: "baggage-claims-pro-duo-unit-a-carry-on-pro-snapmaker-u1.3mf",
      part: "A-ENC1",
      layerHeight: 0.2,
      infill: 20,
      supports: false,
      buildKey: "build-evt1-duo",
    },
  },
  {
    section: "prototype/printing",
    title: "Unit B — Baggage Tag Sidekick (Rev D PETG + TPU Strap)",
    body: "Slim Rev D Heritage Saddle PETG tag body with bayonet UL 4200A cell door and reinforced TPU strap collar (62 x 92 x 12.8 mm).",
    status: "queued",
    data: {
      material: "PETG + TPU 95A",
      settings: "0.16 mm outer finish layer height, 25% gyroid infill, Snapmaker U1 4-toolhead",
      estimate: "21.7 g · 1h 40m",
      fileName: "baggage-claims-pro-duo-unit-b-baggage-tag-sideki-snapmaker-u1.3mf",
      part: "B-ENC1",
      layerHeight: 0.16,
      infill: 25,
      supports: false,
      buildKey: "build-evt1-duo",
    },
  },
];

/** Stage 04 Assembly Steps (`prototype/assembly`). */
export const PRO_DUO_ASSEMBLY_STEPS: readonly ProDuoSeedRow[] = [
  {
    section: "prototype/assembly",
    title: "Phase 1 — Unit A I2S Amp, IMU & FSR Pre-Wire",
    body: "Tin pads on A-U1 (XIAO ESP32S3) and wire A-M1 (MAX98357A), A-M3 (FSR 408 + 10k divider A-M6), and A-M4 (LSM6DS3 IMU).",
    status: "open",
    data: { key: "p1", minutes: 35, time: "35 min" },
  },
  {
    section: "prototype/assembly",
    title: "Phase 2 — Unit A Speaker Cavity & Li-Po Fitment",
    body: "Solder A-M2 40mm 3W speaker to A-M1 +/-, seat acoustic gasket, connect A-M5 JST-PH 1000mAh Li-Po, and close Unit A shell.",
    status: "open",
    data: { key: "p2", after: ["p1"], minutes: 25, time: "25 min" },
  },
  {
    section: "prototype/assembly",
    title: "Phase 3 — Unit B Voice Module & Mylar Speaker",
    body: "Wire B-U1 (XIAO nRF52840 Sense) D6/D7 UART to B-M1 (WT588F02B-8S) and solder B-M2 20mm speaker to B-M1 SPK+/SPK-.",
    status: "open",
    data: { key: "p3", after: ["p2"], minutes: 25, time: "25 min" },
  },
  {
    section: "prototype/assembly",
    title: "Phase 4 — Unit B UL 4200A Coin Bay & Steel Cable Eyelet",
    body: "Install B-M3 parallel 2xCR2032 holder, anchor B-M4 braided steel tag loop, and fasten UL 4200A captive M2 bayonet screw.",
    status: "open",
    data: { key: "p4", after: ["p3"], minutes: 15, time: "15 min" },
  },
  {
    section: "prototype/assembly",
    title: "Phase 5 — Flash Duo Firmware & Pair BLE 5.0 Banter",
    body: "Flash Unit A ESP32S3 Arduino firmware and Unit B nRF52840 BLE beacon sketch; verify RSSI reunion handshake.",
    status: "open",
    data: { key: "p5", after: ["p4"], minutes: 20, time: "20 min" },
  },
  {
    section: "prototype/assembly",
    title: "Phase 6 — Full Acceptance Bench & Drop Inspection",
    body: "Run all 6 EVT-1 Pro Duo acceptance tests (BLE 5.0, FSR grip, 78 dBA audio, UART playback, drop/pull, calipers).",
    status: "open",
    data: { key: "p6", after: ["p5"], minutes: 20, time: "20 min" },
  },
];

/** Stage 05 Suppliers (`production/suppliers`). */
export const PRO_DUO_SUPPLIERS: readonly ProDuoSeedRow[] = [
  {
    section: "production/suppliers",
    title: "Seeed Studio Direct",
    body: "Primary MCU supplier for XIAO ESP32S3 (Pre-Soldered) and XIAO nRF52840 Sense modules.",
    status: "approved",
    data: {
      code: "SEEED",
      supplies: "XIAO ESP32S3 & XIAO nRF52840 Sense MCUs",
      leadTimeDays: 7,
      minOrder: 5,
      location: "Shenzhen / US Warehouse",
      url: "https://www.seeedstudio.com/xiao-series-page",
    },
  },
  {
    section: "production/suppliers",
    title: "Adafruit Industries",
    body: "Class-D I2S MAX98357A breakout boards and cabin-legal 3.7V 1000mAh Li-Po JST-PH packs.",
    status: "approved",
    data: {
      code: "ADAFRUIT",
      supplies: "MAX98357A I2S Amp breakouts, 1000mAh Li-Po packs",
      leadTimeDays: 4,
      minOrder: 1,
      location: "New York, USA",
      url: "https://www.adafruit.com",
    },
  },
  {
    section: "production/suppliers",
    title: "DigiKey Electronics",
    body: "Interlink FSR 408 grip strips, LSM6DS3 IMUs, WT588F voice ICs, 40mm/20mm speakers, CR2032 holders & passive components.",
    status: "approved",
    data: {
      code: "DIGIKEY",
      supplies: "Sensors, voice ICs, speakers, coin holders, resistors",
      leadTimeDays: 3,
      minOrder: 1,
      location: "Thief River Falls, MN",
      url: "https://www.digikey.com",
    },
  },
  {
    section: "production/suppliers",
    title: "Snapmaker Filament & Print Farm",
    body: "In-house 4-toolhead Snapmaker U1 PETG/TPU production for EVT/DVT runs before soft-tooling transition.",
    status: "in use",
    data: {
      code: "SNAPMAKER",
      supplies: "Heritage Saddle PETG, Charcoal PETG, TPU 95A shells & straps",
      leadTimeDays: 2,
      minOrder: 1,
      location: "Austin Proto Lab",
      url: "https://www.snapmaker.com",
    },
  },
];

/** Stage 05 Manufacturing Methods (`production/methods`). */
export const PRO_DUO_METHODS: readonly ProDuoSeedRow[] = [
  {
    section: "production/methods",
    title: "Multi-Toolhead FDM Enclosures (Unit A & Unit B)",
    body: "Snapmaker U1 4-toolhead PETG + TPU prints eliminate gluing steps and embed acoustic grilles & Heritage Saddle trim directly.",
    status: "actual",
    data: { method: "fdm", appliesTo: "A-ENC1", toolingCost: 0, unitCost: 1.26 },
  },
  {
    section: "production/methods",
    title: "Pro Duo Point-to-Point Harness & Closeout",
    body: "Manual jig soldering, JST-PH harness routing, UL 4200A captive M2 torque check, and acoustic gasket seating for EVT-1/Pilot.",
    status: "estimate",
    data: { method: "hand-assembled", appliesTo: "p1", toolingCost: 220, unitCost: 4.5 },
  },
  {
    section: "production/methods",
    title: "1,000-Unit Injection Mould Bridge Tooling",
    body: "Two-cavity aluminum bridge moulds for Unit A and Unit B outer shells when order volume passes 1,000 Pro Duo bundles.",
    status: "estimate",
    data: { method: "injection", appliesTo: "B-ENC1", toolingCost: 6800, unitCost: 1.1 },
  },
];

/** Stage 05 Compliance Checklist (`production/compliance`). */
export const PRO_DUO_COMPLIANCE: readonly ProDuoSeedRow[] = [
  {
    section: "production/compliance",
    title: "FCC Part 15B / 15C Modular BLE 5.0 Authorization",
    body: "Unit A (ESP32S3) and Unit B (nRF52840) use pre-certified shielded RF modules; completed assembly still requires unintentional radiator sDoC verification.",
    status: "applies",
    data: {
      why: "Both units operate active BLE 5.0 2.4 GHz transceivers in consumer US sales.",
      check: "Record Seeed XIAO modular FCC IDs on label and run Part 15B unintentional emitter lab scan on populated EVT-1 Pro Duo set.",
      evidence: "https://www.fcc.gov/oet/ea/fccid",
    },
  },
  {
    section: "production/compliance",
    title: "FAA PackSafe & IATA Lithium Battery Segregation",
    body: "Unit A carries a 3.7V 1000mAh Li-Po (3.7 Wh, cabin-only carry-on); Unit B uses 2xCR2032 (`0.14 g` Li-metal, below `0.3 g` checked-bag allowance).",
    status: "applies",
    data: {
      why: "Checked luggage cannot contain unshielded rechargeable Li-ion cells without carrier restrictions; Pro Duo cleanly splits cell chemistry per unit.",
      check: "Include clear Hang-Tag / Manual icon distinguishing Carry-On Pod (cabin) vs Sidekick Tag (checked/carry-on) and keep UN38.3 test reports on file.",
      evidence: "https://www.faa.gov/hazmat/packsafe/lithium-batteries",
    },
  },
  {
    section: "production/compliance",
    title: "UL 4200A / Reese's Law Coin-Cell Enclosure Safety",
    body: "Mandatory federal safety standard (16 CFR Part 1263) for consumer products using CR2032 lithium coin cells (Unit B B-M3).",
    status: "applies",
    data: {
      why: "Unit B houses two CR2032 coin cells; tool-required fastener and warning labels are legally required for US distribution.",
      check: "Verify captive M2 screw remains retained when door opens, run UL 4200A 1 m drop & crush abuse tests, and add permanent warning icons inside cell bay & packaging.",
      evidence: "https://www.cpsc.gov/Business--Manufacturing/Business-Education/Business-Guidance/Button-Cell-and-Coin-Battery",
    },
  },
  {
    section: "production/compliance",
    title: "RoHS 3 & CE RED Conformity (EU Markets)",
    body: "Leadless SAC305 assembly and EU 2.4 GHz Radio Equipment Directive technical file for direct EU storefront orders.",
    status: "to check",
    data: {
      why: "Target EU travelers alongside US launch requires RoHS material declarations and CE RED EMC summary.",
      check: "Archive DigiKey/Seeed/Adafruit RoHS certificates for all 12 electronic parts and prepare EU Declaration of Conformity.",
      evidence: "https://single-market-economy.ec.europa.eu/single-market/european-standards/harmonised-standards/radio-equipment_en",
    },
  },
];

/** Stage 05 Production Economics & Batch Plan (`production/economics`, `production/batches`). */
export const PRO_DUO_ECONOMICS: readonly ProDuoSeedRow[] = [
  {
    section: "production/economics",
    title: "Retail Gift Box, Handle Strap Insert & Quick-Start Card",
    body: "Die-cut corrugated Pro Duo tray holding Unit A and Unit B side-by-side with FAA bag-placement legend.",
    status: "estimate",
    data: { kind: "packaging", amount: 1.85 },
  },
  {
    section: "production/economics",
    title: "EVT / Pilot Bench Assembly & Audio Test Labour",
    body: "18 minutes per pair at $20/hr blended bench labour covering harness solder, firmware flash, and SPL check.",
    status: "estimate",
    data: { kind: "labour", labourMinutes: 18, rate: 20 },
  },
  {
    section: "production/economics",
    title: "Inbound Component Freight & Battery Hazmat Handling",
    body: "Prorated courier shipping per Pro Duo kit across Seeed, DigiKey, and Adafruit consolidated orders.",
    status: "estimate",
    data: { kind: "shipping-in", amount: 1.2 },
  },
  {
    section: "production/economics",
    title: "3% Yield & Rework Scrap Allowance",
    body: "Buffer for 3D-print bed blemishes, jumper rework, or acoustic gasket alignment.",
    status: "estimate",
    data: { kind: "scrap", percent: 3 },
  },
  {
    section: "production/economics",
    title: "1 unit (Pro Duo Prototype Estimate)",
    body: "Single EVT-1 Pro Duo pair BOM ($52.94 electronics + $1.26 Snapmaker filament) plus hand-assembly & tray packaging.",
    status: "estimate",
    data: { kind: "other-unit", volume: "1 unit", cogs: "$62.05", amount: 0 },
  },
  {
    section: "production/economics",
    title: "100 units (Kickstarter Pilot Target)",
    body: "Volume panelized electronics + Snapmaker farm shells bringing Pro Duo bundle landed COGS under $36.",
    status: "estimate",
    data: { kind: "other-unit", volume: "100 units", cogs: "$35.80", amount: 0 },
  },
  {
    section: "production/economics",
    title: "1,000 units (Turnkey Contract Manufacturing)",
    body: "Combined Unit A + Unit B SMT PCBA & bridge-moulded enclosures at Kickstarter fulfillment scale.",
    status: "estimate",
    data: { kind: "other-unit", volume: "1,000 units", cogs: "$22.40", amount: 0 },
  },
];

export const PRO_DUO_BATCHES: readonly ProDuoSeedRow[] = [
  {
    section: "production/batches",
    title: "EVT-1 Airport Test Batch (5 Pro Duo Pairs)",
    body: "Five complete Unit A + Unit B sets printed on Snapmaker U1 for telemetry tuning, UL 4200A drop checks, and unbranded launch filming.",
    status: "building",
    data: { units: 5, targetDate: "2026-12-18", build: "EVT-1 Pro Duo Works-Like" },
  },
  {
    section: "production/batches",
    title: "Kickstarter Pilot Run (100 Pro Duo Pairs)",
    body: "First fulfillment batch built from verified DVT-1 Heritage Saddle BOM once EVT-1 passes all 6 acceptance tests.",
    status: "planned",
    data: { units: 100, targetDate: "2027-02-15", build: "DVT-1 Heritage Saddle Looks-Like" },
  },
];

/** Stage 06 Brand Kit (`marketing/brand`) — Heritage Saddle & Charcoal Series. */
export const PRO_DUO_BRAND_KIT: ProDuoSeedRow = {
  section: "marketing/brand",
  title: "Baggage Claims Pro Duo — Heritage Saddle Brand Kit",
  body: "Official voice rules, WCAG-checked Heritage Saddle & Luggage Charcoal palette, typography, tagline, and boilerplate for both Pro Duo units.",
  status: "approved",
  data: {
    kind: "kit",
    voiceSummary: "Bags speak in first person—deadpan host vs chaotic carry-on (Unit A) and travel-weary checked sidekick (Unit B).",
    rules: [
      {
        rule: "The luggage speaks in first person; Unit A and Unit B tease each other, never the customer.",
        doExample: "Unit A: 'Where have you BEEN?!' — Unit B: 'Do not ask about Terminal C.'",
        dontExample: "Our smart IoT speaker monitors accelerometer thresholds.",
      },
      {
        rule: "Keep gags tied to real airport moments (scale, conveyor, carousel, overhead bin).",
        doExample: "Sixty-two pounds? Mostly souvenirs and three pairs of shoes you will not wear.",
        dontExample: "Random fart noises with no travel context.",
      },
      {
        rule: "Lead with video proof of the moment before explaining specs.",
        doExample: "Grab the handle -> hear it complain -> pan to the confused agent.",
        dontExample: "ESP32-S3 dual-core LX7 @ 240 MHz inside every paragraph.",
      },
    ],
    colours: [
      { role: "primary", name: "Heritage Saddle", hex: "#9E6327" },
      { role: "secondary", name: "Luggage Charcoal", hex: "#2B2A29" },
      { role: "secondary", name: "Signal Orange", hex: "#E05A10" },
    ],
    headingFont: "Space Grotesk",
    bodyFont: "Inter",
    tagline: "Two bags. Zero chill. Paired luggage that talks back.",
    boilerplate: "Baggage Claims builds travel comedy hardware—starting with Pro Duo, a BLE 5.0 Carry-On Handle Pod (Unit A) paired with a Heritage Saddle Checked Tag (Unit B).",
  },
};

/** Stage 06 Positioning statement (`marketing/positioning`). */
export const PRO_DUO_POSITIONING: ProDuoSeedRow = {
  section: "marketing/positioning",
  title: "Pro Duo Positioning Statement",
  body: "Core two-unit market positioning aligned with the Heritage Saddle Brand Kit.",
  status: "approved",
  data: {
    kind: "statement",
    forWhom: "frequent flyers and irreverent gag-gift buyers",
    need: "hilarious, effortless travel comedy the whole carousel reacts to",
    productIs: "a paired two-unit talking luggage system (Carry-On Pro + Checked Sidekick Tag)",
    thatDoes: "senses real grip, weight & conveyor bumps and swaps synced BLE 5.0 banter when your bags reunite",
    unlike: "silent Bluetooth trackers or one-note novelty keychains",
    difference: "split cabin Li-Po + checked coin-cell compliance with dual-unit conversational timing",
    messages: [
      { text: "Carry-On Pod (Unit A) + Checked Sidekick Tag (Unit B) swap synced BLE 5.0 comebacks at baggage claim.", proof: [] },
      { text: "Tactile FSR handle grip upstairs meets 6-axis impact sensing downstairs—without annoying everyone mid-flight.", proof: [] },
      { text: "Cabin-legal 3.7 Wh Li-Po on the carry-on and IATA-compliant UL 4200A dual CR2032 on the checked bag.", proof: [] },
    ],
  },
};

/** Stage 07 Amazon Listing (`sales/listing`) — checked to have 0 refusals AND 0 policy warnings. */
export const PRO_DUO_LISTING: ProDuoSeedRow = {
  section: "sales/listing",
  title: "Amazon Listing — Baggage Claims Pro Duo (Electronics)",
  body: "Complete two-unit Amazon listing crafted within Amazon Electronics character/byte limits with zero restricted claims.",
  status: "ready",
  data: {
    category: "electronics",
    fields: {
      title: "Baggage Claims Pro Duo Talking Luggage Set — Carry-On Handle Audio Pod + Checked Suitcase Tag with Motion & Grip Humor",
      bullets: [
        "TWO-BAG COMEDY DUO: Pairs the Carry-On Pro handle pod with the slim Heritage Saddle baggage tag so your cabin roller and checked suitcase swap sarcastic airport banter at check-in and carousel pickup.",
        "SMART MOTION & GRIP SENSING: Handle grip force strip reacts when agents lift or squeeze your telescoping handle, while 6-axis motion sensing triggers wisecracks for scale weigh-ins, bumpy conveyors, and dizzying carousel spins.",
        "POWER BUILT FOR CABIN & CHECKED LUGGAGE: Carry-On Pro runs on a cabin-friendly rechargeable cell feeding a crisp 3.2W cavity speaker; Sidekick Tag runs on coin cells secured behind a captive UL 4200A screw door.",
        "QUIET FLIGHT GOVERNOR: Smart cooldown limits speech frequency and honors dark-hold rest timers so your bags steal laughs at the curb and carousel without nagging in transit.",
        "HERITAGE SADDLE HARDWARE: Durable tactile shells in Saddle Brown & Charcoal mount securely with a neoprene handle saddle wrap and braided stainless steel tag cable.",
      ],
      description:
        "Make every layover and baggage carousel memorable with Baggage Claims Pro Duo. This two-piece talking luggage kit combines Unit A (a compact Carry-On Pro handle pod with built-in grip sensing and full-range voice output) and Unit B (a slim checked-bag sidekick tag with impact sensing and a steel attachment cable). When both bags come within Bluetooth range after landing, they greet each other with deadpan travel banter built for frequent flyers and memorable gifting.",
      searchTerms: "funny luggage tag talking suitcase gadget travel gag gift carry on accessory airport humor gift bag speaker",
    },
  },
};

/** Stage 07 Sales Channels (`sales/channels`) for the Pro Duo Bundle. */
export const PRO_DUO_CHANNELS: readonly ProDuoSeedRow[] = [
  {
    section: "sales/channels",
    title: "Own site (Bundle Direct)",
    body: "Direct DTC storefront bundle (Unit A + Unit B Heritage Saddle Pro Duo Kit).",
    status: "planned",
    data: {
      price: 69,
      platformPercent: 2.9,
      platformFixed: 0.3,
      paymentPercent: 0,
      paymentFixed: 0,
      fulfilment: 6.5,
      returnsPercent: 3,
      adCost: 8,
    },
  },
  {
    section: "sales/channels",
    title: "Kickstarter Early-Bird Pro Duo",
    body: "Flagship crowdfunding reward tier for two-unit Pro Duo bundle.",
    status: "planned",
    data: {
      price: 59,
      platformPercent: 5,
      platformFixed: 0,
      paymentPercent: 3.5,
      paymentFixed: 0.25,
      fulfilment: 6.5,
      returnsPercent: 1,
      adCost: 6,
    },
  },
  {
    section: "sales/channels",
    title: "Amazon Electronics Marketplace",
    body: "FBA Pro Duo bundle retail channel.",
    status: "planned",
    data: {
      price: 74,
      platformPercent: 15,
      platformFixed: 0,
      paymentPercent: 0,
      paymentFixed: 0,
      fulfilment: 6.85,
      returnsPercent: 5,
      adCost: 9,
    },
  },
  {
    section: "sales/channels",
    title: "Airport Gift & Travel Wholesale",
    body: "Keystone wholesale counter-display bundle with push-to-banter sample switch.",
    status: "planned",
    data: {
      price: 38,
      platformPercent: 0,
      platformFixed: 0,
      paymentPercent: 2.9,
      paymentFixed: 0,
      fulfilment: 2.5,
      returnsPercent: 1,
      adCost: 0,
    },
  },
];

/** Stage 06 Ads / Landing / Social / Announce Pro Duo rows. */
export const PRO_DUO_MARKETING_EXTRAS: readonly ProDuoSeedRow[] = [
  {
    section: "marketing/ads",
    title: "Two bags reunite on Carousel 4 and argue about Terminal C",
    body: "Hero 15-second X/TikTok vertical hook showing Carry-On Pro and Heritage Saddle Tag trading lines.",
    status: "draft",
    data: {
      channel: "x-ads",
      stopRule: "Pause ad if cost per Pro Duo bundle order exceeds $14 after $60 spend; scale above 2.5% CTR.",
      costPerOrderCeilingMinor: 1400,
      minSpendBeforeJudgingMinor: 6000,
      currency: "USD",
      fields: {
        postText: "Checked bag just rolled off Carousel 4 and told my carry-on to never speak about Terminal C again. Yes, both bags talk now.",
        url: "https://baggageclaims.example/pro-duo",
      },
    },
  },
  {
    section: "marketing/landing",
    title: "Pro Duo Hero — Two Bags, Zero Chill",
    body: "Landing hero block introducing Unit A Carry-On Pro (96x50x30 mm) + Unit B Heritage Saddle Tag (62x92x12.8 mm).",
    status: "approved",
    data: { page: "pro-duo", kind: "hero", order: 1, path: "/pro-duo", cta: "Reserve Pro Duo" },
  },
  {
    section: "marketing/social",
    title: "Unit A + Unit B Carousel Reunion Clip",
    body: "Wait for it: my carry-on asked my checked suitcase how the hold was. The suitcase yelled at the baggage cart instead. #travelhumor #baggageclaims",
    status: "approved",
    data: { channel: "tiktok" },
  },
  {
    section: "marketing/announce",
    title: "Launch Day Email — Meet Baggage Claims Pro Duo",
    body: "Your carry-on and checked suitcase finally share a sense of humor. Paired BLE 5.0 banter, tactile handle grip sensing, and airline-ready battery design.",
    status: "approved",
    data: {
      kind: "email",
      subjects: ["Two bags. Zero chill. Pro Duo is here.", "Your carry-on and suitcase are talking behind your back"],
      previewText: "Unit A Handle Pod + Unit B Heritage Saddle Tag — synced travel comedy.",
    },
  },
];

/** Complete bidirectional Requirement -> BOM Parts (`A-*`/`B-*`) -> Tests matrix. */
export const PRO_DUO_TRACE_LINKS: readonly ProDuoTraceLink[] = [
  {
    requirementKey: "req-duo-ble",
    partRefs: ["A-U1", "B-U1"],
    testKeys: ["test-duo-ble"],
    reason: "XIAO ESP32S3 (A-U1) scans BLE 5.0 frames from XIAO nRF52840 Sense (B-U1).",
  },
  {
    requirementKey: "req-duo-grip",
    partRefs: ["A-U1", "A-M3", "A-M4", "A-M6"],
    testKeys: ["test-duo-grip"],
    reason: "FSR 408 handle strip (A-M3) + 10k divider (A-M6) + LSM6DS3 IMU (A-M4) feed A-U1 grip classifier.",
  },
  {
    requirementKey: "req-duo-audio-a",
    partRefs: ["A-U1", "A-M1", "A-M2"],
    testKeys: ["test-duo-audio-a"],
    reason: "MAX98357A Class-D amp (A-M1) drives the 40mm 3W speaker (A-M2) over I2S from A-U1.",
  },
  {
    requirementKey: "req-duo-audio-b",
    partRefs: ["B-U1", "B-M1", "B-M2"],
    testKeys: ["test-duo-audio-b"],
    reason: "B-U1 UART lines drive WT588F02B-8S voice module (B-M1) into the 20mm mylar speaker (B-M2).",
  },
  {
    requirementKey: "req-duo-power-iata",
    partRefs: ["A-M5", "B-M3", "B-M4"],
    testKeys: ["test-duo-power-iata"],
    reason: "1000mAh Li-Po JST-PH (A-M5) serves cabin Unit A; dual CR2032 holder (B-M3) & steel cable loop (B-M4) secure checked Unit B.",
  },
  {
    requirementKey: "req-duo-cad-fit",
    partRefs: ["A-ENC1", "B-ENC1"],
    testKeys: ["test-duo-cad-fit"],
    reason: "Snapmaker U1 Heritage Saddle shells A-ENC1 & B-ENC1 house all electronic subassemblies with 0 collisions.",
  },
];

/** Canonical summary surfaced on the public `/welcome` Pro Duo showcase panel. */
export interface ProDuoWelcomeSummary {
  name: string;
  tagline: string;
  bomCount: number;
  wireCount: number;
  ercErrors: number;
  collisions: number;
  unitA: { label: string; dimsMm: string; mcu: string; audioPower: string; render: string; undersideRender: string };
  unitB: { label: string; dimsMm: string; mcu: string; audioPower: string; render: string };
}

export const PRO_DUO_WELCOME_SUMMARY: ProDuoWelcomeSummary = {
  name: "Baggage Claims Pro Duo (Unit A + Unit B)",
  tagline: "Paired BLE 5.0 Carry-On Handle Pod + Heritage Saddle Checked Tag — 0 ERC errors, 0 CAD collisions.",
  bomCount: 14,
  wireCount: 26,
  ercErrors: 0,
  collisions: 0,
  unitA: {
    label: "Unit A · Carry-On Pro",
    dimsMm: "96 × 50 × 30 mm",
    mcu: "XIAO ESP32S3 + FSR 408 + LSM6DS3",
    audioPower: "MAX98357A 3.2W Amp · 40mm Speaker · 3.7V 1000mAh Li-Po",
    render: "/landing/carryon_pro_hero.png",
    undersideRender: "/landing/carryon_pro_underside.png",
  },
  unitB: {
    label: "Unit B · Baggage Tag Sidekick",
    dimsMm: "62 × 92 × 12.8 mm",
    mcu: "XIAO nRF52840 Sense (IMU + BLE 5.0)",
    audioPower: "WT588F02B-8S Voice · 20mm Speaker · 2×CR2032 UL 4200A",
    render: "/landing/BaggageClaims_Tag_RevD_A1_hero.webp",
  },
};

/** Combined Stage 01–07 upsert list used by `seedProDuoShowcase` (`v3`). */
export function getAllProDuoStageRows(): ProDuoSeedRow[] {
  return [
    ...PRO_DUO_CONCEPT_EXTRAS,
    ...PRO_DUO_REQUIREMENTS,
    ...PRO_DUO_TESTS,
    ...PRO_DUO_BUILDS,
    ...PRO_DUO_PRINT_JOBS,
    ...PRO_DUO_ASSEMBLY_STEPS,
    ...PRO_DUO_SUPPLIERS,
    ...PRO_DUO_METHODS,
    ...PRO_DUO_COMPLIANCE,
    ...PRO_DUO_ECONOMICS,
    ...PRO_DUO_BATCHES,
    PRO_DUO_BRAND_KIT,
    PRO_DUO_POSITIONING,
    PRO_DUO_LISTING,
    ...PRO_DUO_CHANNELS,
    ...PRO_DUO_MARKETING_EXTRAS,
  ];
}
