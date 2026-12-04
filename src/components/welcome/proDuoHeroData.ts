export type BanterTrigger = {
  id: "grip" | "scale" | "reunion";
  label: string;
  unitALine: string;
  unitBLine: string;
  telemetry: string;
};

export const PRO_DUO_HERO_COPY = {
  badge: "Baggage Claims Pro Duo · Two-Unit Hardware Flagship",
  headline: "Carry-On Pro + Checked Sidekick synchronized in one workspace.",
  sub: "Inspect every schematic wire, enclosure wall, landed BOM cost, and retail margin generated from one live Envelope v2 project.",
  proofChips: [
    "14 BOM parts",
    "26 verified nets",
    "0 ERC errors",
    "7 CSG CAD renders",
    "UL 4200A + FAA",
    "$19.38 landed -> $69 MSRP",
  ],
  triggers: [
    {
      id: "grip",
      label: "Handle Lift",
      unitALine: "Unit A (Carry-On Pro): Easy on the handle—my ESP32-S3 is doing the heavy lifting upstairs.",
      unitBLine: "Unit B (Sidekick Tag): Meanwhile I am headed to cargo on coin cells. Appreciate the sympathy.",
      telemetry: "FSR grip 4.8 N -> I2S 3.2 W speech -> BLE 5.0 advert",
    },
    {
      id: "scale",
      label: "Scale Weigh-In",
      unitALine: "Unit A (Carry-On Pro): Fifty-one pounds? Those are airport magnets and overpacked boots, pal.",
      unitBLine: "Unit B (Sidekick Tag): My 6-axis IMU felt you flinch at the bag drop.",
      telemetry: "MPU6050 impact peak 3.1 g -> WT588F UART line #04",
    },
    {
      id: "reunion",
      label: "Carousel Reunion",
      unitALine: "Unit A (Carry-On Pro): Look who survived Terminal C—reunited within four meters.",
      unitBLine: "Unit B (Sidekick Tag): Tell the carousel operator I expect hazard pay next trip.",
      telemetry: "BLE RSSI -54 dBm handshake -> synchronized dual-unit cue",
    },
  ] satisfies BanterTrigger[],
} as const;
