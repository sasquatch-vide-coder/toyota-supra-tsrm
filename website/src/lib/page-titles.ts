import { cleanText, titleCase } from "./seo";

// Hand-checked topics for cited scans, including pages that continue a procedure.
const topics: Record<string, string> = {
  "mk2/IG/6": "5M-GE Spark Plug Inspection, Gap and Torque",
  "mk2/MA/2": "Normal Maintenance Schedule",
  "mk2/MA/3": "Severe Service Schedule",
  "mk2/MA/5": "Spark Plugs, Air Filter, Oil and Coolant",
  "mk2/MA/9": "Ball Joints, Manual Transmission and Differential Oil",
  "mk2/MA/10": "Automatic Transmission Fluid and Wheel Bearing Grease",
  "mk2/LU/2": "5M-GE Oil Pressure Check and Troubleshooting",
  "mk2/LU/3": "5M-GE Oil and Filter Change",
  "mk2/FI/25": "5M-GE Diagnostic Codes 11, 12, 13, 14 and 21",
  "mk2/FI/69": "Fuel Pump Circuit Opening Relay Test",
  "mk2-ewd/RL/1": "Engine Bay and Interior Relay Locations",
  "mk2-ewd/RL/2": "Junction Blocks 2 and 3, Fuses and Relays",
  "mk3/IG/8": "7M Spark Plug Inspection, Gap and Torque",
  "mk3/IG/11": "7M-GTE Spark Test and Ignition Leads",
  "mk3/IG/12": "7M-GTE Ignition Coil Tests",
  "mk3/IG/13": "7M-GTE Ignition Coil Installation",
  "mk3/IG/20": "7M Ignition Timing and Idle Speed",
  "mk3/IG/25": "7M-GTE Cam Position Sensor and Timing Adjustment",
  "mk3/MA/2": "Maintenance Schedule A",
  "mk3/MA/4": "Maintenance Schedule B",
  "mk3/MA/7": "7M Spark Plugs, Air Filter, Oil and Coolant",
  "mk3/MA/11": "Ball Joints, Manual Transmission and Differential Oil",
  "mk3/MA/12": "Automatic Transmission Fluid and Chassis Torque",
  "mk2/E/3": "1986 Celica Supra Wiring Diagram",
  "mk2/E/15": "Taillights and Illumination",
  "mk3/AB/1": "Section Contents",
  "mk4/EM/2": "Section Divider",
  "mk3/LU/4": "7M Oil Pressure Check and Troubleshooting",
  "mk3/LU/6": "7M Oil Capacity, Filter and Drain Plug Torque",
  "mk3/FI/23": "Check Engine Light and Diagnostic Connector",
  "mk3/FI/24": "Reading Check Engine Light Flash Codes",
  "mk3/FI/25": "Clearing Diagnostic Codes with the EFI Fuse",
  "mk3/FI/26": "7M Diagnostic Codes 12, 13, 14, 21, 22 and 24",
  "mk3/FI/28": "7M Diagnostic Codes Including 34, 41 and 52",
  "mk3/FI/72": "Fuel Pressure Gauge Installation",
  "mk3/FI/73": "7M-GE and 7M-GTE Fuel Pressure Tests",
  "mk3/FI/113": "Water Temperature Sensor Resistance Chart",
  "mk3/FI/114": "Fuel Pump Relay Location and Test",
  "mk3-ewd/RL/1": "Engine Bay Relays and Junction Block 2",
  "mk4/MA/2": "Maintenance Schedule A",
  "mk4/MA/4": "Maintenance Schedule B",
  "mk4/MA/6": "Air Filter and Spark Plug Inspection",
  "mk4/MA/7": "2JZ Spark Plug Torque and 2JZ-GE Oil Capacity",
  "mk4/MA/8": "2JZ-GTE Oil Capacity and 2JZ Coolant Capacities",
  "mk4/MA/14": "Manual and Automatic Transmission Fluids",
  "mk4/MA/15": "Automatic Fluid Level and Differential Oil",
  "mk4/IGE/6": "2JZ-GE Spark Plug Inspection, Gap and Torque",
  "mk4/IGTE/4": "2JZ-GTE Spark Plug Inspection and Gap",
  "mk4/IGTE/5": "2JZ-GTE Spark Plug Torque and Ignition Coil Tests",
  "mk4/LU/3": "Oil Pressure Test Preparation",
  "mk4/LU/4": "2JZ Oil Pressure Test and Specifications",
  "mk4/LU/6": "2JZ Oil Capacity and Drain Plug Torque",
  "mk4/SFTE/7": "2JZ-GTE Fuel Pump and Pressure Gauge Setup",
  "mk4/SFTE/8": "2JZ-GTE Fuel Pressure Test",
  "mk4/SFGE/7": "2JZ-GE Fuel Pump and Pressure Gauge Setup",
  "mk4/SFGE/8": "2JZ-GE Fuel Pressure Test",
  "mk4/TGTE/68": "2JZ-GTE Throttle Position Sensor Codes 41 and 47",
  "mk4/TGTE/76": "2JZ-GTE Knock Sensor Codes 52 and 55",
  "mk4-ewd/RL/1": "Engine Bay and Instrument Panel Relay Locations",
  "mk4-ewd/RL/2": "Fuel Pump ECU, Body and Seat Relays",
  "mk4-ewd/RL/3": "Left Kick Panel Junction Block 1",
  "mk4-ewd/RL/5": "Engine Bay Fuse and Relay Block 2",
};

export function pageTopic(directory: string, section: string, page: number, title: string, header: string, text?: string) {
  const topic = topics[`${directory}/${section}/${page}`];
  if (topic) return topic;
  if (cleanText(title)) return title;
  // Use complete numbered procedure headings, never arbitrary body text or specs.
  const step = text?.match(/^\s*(?:\d{1,2}|[A-Z])\. +((?:ADJUST|CHECK|INSPECT|INSTALL|MEASURE|REMOVE|REPLACE|TEST|REINSTALL|ASSEMBLE|DISASSEMBLE) [A-Z0-9 .()/-]{5,58})\s*$/m)?.[1]?.trim();
  if (step && !/\b(AND|THE|FROM|FOR|WITH|OF|TO|FOLLOWING|NO\.)$/.test(step)) return titleCase(step);
  if (directory.endsWith("-ewd")) return "Wiring Diagram";
  if (/^[-–—\s]*MEMO[-–—\s]*$/i.test(text || header)) return "Memo";
  if (/DTC No\..*MIL Blinks/i.test(text || "")) return "Diagnostic Trouble Codes and Detection Conditions";
  if (/Trouble Area.*Malfunction Indicator Lamp/i.test(text || "")) return "Diagnostic Trouble Areas and Warning Lamp";
  const [, subject] = cleanText(header).split(/ (?:[—–]|--?) /, 2);
  if (subject === "Wiring Diagram") return titleCase(header);
  return titleCase(subject || header) || "Wiring Diagram";
}
