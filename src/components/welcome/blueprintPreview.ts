/**
 * Pure deterministic concept blueprint generator used by the 60-second `/welcome` previewer.
 */

export type BlueprintPresetKey = "pro-duo" | "soil-pod" | "air-monitor" | "bike-radar";

export type BlueprintPreview = {
  key: string;
  title: string;
  subtitle: string;
  boardProfile: string;
  enclosureSpec: string;
  bomSummary: string;
  landedEstimate: string;
  suggestedMsrp: string;
  complianceTracks: string[];
  stages: Array<{ stage: string; artifact: string }>;
};

export const BLUEPRINT_PRESETS: Array<{ key: BlueprintPresetKey; label: string; prompt: string }> = [
  {
    key: "pro-duo",
    label: "BLE Luggage Comedy Duo",
    prompt: "Talking carry-on handle pod paired via BLE 5.0 with a slim checked-suitcase tag",
  },
  {
    key: "soil-pod",
    label: "Smart Plant Soil Pod",
    prompt: "Capacitive moisture probe with solar trickle charge and e-ink watering gauge",
  },
  {
    key: "air-monitor",
    label: "Workshop CO2 & VOC Node",
    prompt: "Desk air quality node with SCD41 CO2 sensor, buzzer alert, and magnetic wall dock",
  },
  {
    key: "bike-radar",
    label: "Bike Ultrasonic Tail-Light",
    prompt: "Seatpost ultrasonic proximity warning ring with brake deceleration LED matrix",
  },
];

const PRESET_MAP: Record<BlueprintPresetKey, BlueprintPreview> = {
  "pro-duo": {
    key: "pro-duo",
    title: "Baggage Claims Pro Duo (Unit A + Unit B)",
    subtitle: "Paired BLE 5.0 travel hardware with FSR grip trigger upstairs & coin-cell impact tag downstairs.",
    boardProfile: "XIAO ESP32-S3 (Unit A) + XIAO nRF52840 (Unit B)",
    enclosureSpec: "96×50×30 mm ABS-GF + TPU saddle (Unit A) & 62×92×12.8 mm PETG + UL 4200A screw door (Unit B)",
    bomSummary: "14 parts · 26 ERC-clean nets · MAX98357A + WT588F audio · FSR-408 + MPU6050",
    landedEstimate: "$19.38 landed (qty 100)",
    suggestedMsrp: "$69 bundle",
    complianceTracks: ["FCC Part 15B/15C", "FAA PackSafe 3.7 Wh", "UL 4200A coin door", "RoHS 3 + CE RED"],
    stages: [
      { stage: "01 Concept", artifact: "9-part story + $750 EVT validation tree" },
      { stage: "03 Design", artifact: "Paired 3D Studio + 7 renders + 0-ERC wiring" },
      { stage: "04 Prototype", artifact: "Snapmaker U1 .3mf plates + Virtual Assembly" },
      { stage: "05-07 Launch", artifact: "$19.38 landed BOM + Electronics listing + 4 channels" },
    ],
  },
  "soil-pod": {
    key: "soil-pod",
    title: "HydroPulse Soil & Light Pod",
    subtitle: "Weather-sealed planter spike reading moisture, ambient light, and e-ink irrigation status.",
    boardProfile: "Seeed XIAO nRF52840 + capacitive probe + 1.54 in e-paper",
    enclosureSpec: "110×34×22 mm conformal PETG stake + EPDM O-ring cap",
    bomSummary: "9 parts · 16 nets · LiFePO4 14500 cell + 5V mini PV charger",
    landedEstimate: "$14.80 landed (qty 100)",
    suggestedMsrp: "$49 retail",
    complianceTracks: ["FCC Part 15C BLE", "IP65 gasket compression check", "RoHS 3 compliant solder"],
    stages: [
      { stage: "01 Concept", artifact: "Houseplant watering pain brief + battery sizing gate" },
      { stage: "03 Design", artifact: "Conformal stake CSG solid + solar cap lip geometry" },
      { stage: "04 Prototype", artifact: "Bambu/Snapmaker PETG test print + deep-sleep verification" },
      { stage: "05-07 Launch", artifact: "Direct garden store + Maker Kickstarter tier economics" },
    ],
  },
  "air-monitor": {
    key: "air-monitor",
    title: "ShopAir CO2 & Dust Sentinel",
    subtitle: "Workshop air monitor driving high-contrast LED matrix thresholds during lasers, solder, and resin cures.",
    boardProfile: "Seeed XIAO ESP32-S3 + Sensirion SCD41 CO2 + 8x16 LED matrix",
    enclosureSpec: "88×58×28 mm perforated matte ABS-GF + rear magnetic dock",
    bomSummary: "10 parts · 18 nets · USB-C 5V rail + piezeo buzzer alarm",
    landedEstimate: "$22.40 landed (qty 100)",
    suggestedMsrp: "$79 workshop unit",
    complianceTracks: ["FCC Part 15B digital radiator", "Ventilation airflow baffle DFM", "RoHS 3"],
    stages: [
      { stage: "01 Concept", artifact: "CO2 ppm threshold spec (1,000 / 1,800 ppm alert rules)" },
      { stage: "03 Design", artifact: "Chambered thermal isolation for clean SCD41 readings" },
      { stage: "04 Prototype", artifact: "Calibration soak test + magnetic wall plate assembly" },
      { stage: "05-07 Launch", artifact: "Amazon Electronics + woodworking newsletter bundle" },
    ],
  },
  "bike-radar": {
    key: "bike-radar",
    title: "RearGuard Tail Proximity Pod",
    subtitle: "Seatpost warning light combining braking accelerometer detection with rearview ultrasonic zone alerts.",
    boardProfile: "Seeed XIAO ESP32-S3 + MPU6050 + waterproof sonar transceiver + RGB arc",
    enclosureSpec: "74×40×32 mm UV-stabilized ASA + reinforced silicone saddle clamp",
    bomSummary: "11 parts · 20 nets · 800 mAh Li-Po + constant-current LED driver",
    landedEstimate: "$18.10 landed (qty 100)",
    suggestedMsrp: "$64 retail",
    complianceTracks: ["UN38.3 Li-Po transport", "IPX5 spray seal check", "FCC Part 15B"],
    stages: [
      { stage: "01 Concept", artifact: "Daytime lumens vs battery runtime trade-off gate" },
      { stage: "03 Design", artifact: "Angled beam optics pocket + ultrasonic horn cutout" },
      { stage: "04 Prototype", artifact: "Vibration pull test + rain-seal curing check" },
      { stage: "05-07 Launch", artifact: "DTC cycling bundle + bike shop wholesale price tier" },
    ],
  },
};

/**
 * Generates an instant structured 7-stage hardware outline from a preset key or custom concept string.
 *
 * Args:
 *   input: Preset key (`pro-duo`, etc.) or custom one-line hardware concept description.
 *
 * Returns:
 *   Deterministic BlueprintPreview estimate covering MCU, enclosure, BOM, economics, and compliance.
 */
export function generateBlueprintPreview(input: string): BlueprintPreview {
  const trimmed = input.trim();
  if ((trimmed as BlueprintPresetKey) in PRESET_MAP) {
    return PRESET_MAP[trimmed as BlueprintPresetKey];
  }
  const lower = trimmed.toLowerCase();
  const isBleOrBattery = /\b(ble|bluetooth|tag|wearable|portable|battery|bag)\b/.test(lower);
  const isAudio = /\b(talk|voice|audio|speaker|sound|music|alert|chime)\b/.test(lower);
  const isSensor = /\b(sensor|temp|moisture|co2|light|motion|distance|radar)\b/.test(lower);

  const mcu = isBleOrBattery ? "Seeed XIAO nRF52840 / ESP32-S3" : "Seeed XIAO ESP32-S3";
  const audioNote = isAudio ? "I2S 3.2 W Class-D amp + cavity speaker" : "Status NeoPixel + piezo indicator";
  const sensorNote = isSensor ? "I2C sensor breakout on Qwiic rail" : "Digital tactile input + IMU";
  const cleanTitle = trimmed.length > 0 ? trimmed.slice(0, 68) : "Custom Connected Hardware Concept";

  return {
    key: "custom",
    title: `Concept Preview: ${cleanTitle}`,
    subtitle: "Instant structural estimate generated across Shipwright Stages 01–07. Subscribe to materialize full CAD, BOM, and code.",
    boardProfile: `${mcu} · ${sensorNote}`,
    enclosureSpec: "Custom parametric snap-fit shell in PETG / ABS-GF with 2.0 mm perimeter wall check",
    bomSummary: `10-14 estimated parts · 0-ERC starter harness · ${audioNote}`,
    landedEstimate: "$15.50 - $23.00 landed est. (qty 100)",
    suggestedMsrp: "$54 - $74 retail target",
    complianceTracks: ["FCC Part 15B / 15C pre-check", "Battery cell safety & enclosure pull test", "RoHS 3"],
    stages: [
      { stage: "01 Concept", artifact: "Core proposition, audience & validation budget gate" },
      { stage: "03 Design", artifact: `${mcu} starter netlist & parametric enclosure draft` },
      { stage: "04 Prototype", artifact: "Plate slicer job + Virtual Assembly build checklist" },
      { stage: "05-07 Launch", artifact: "Tiered unit economics & Amazon / DTC launch copy draft" },
    ],
  };
}
