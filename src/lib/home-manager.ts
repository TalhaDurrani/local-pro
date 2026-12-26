export const EQUIPMENT_CATEGORIES = ["AC", "Electrical", "UPS / Solar", "Plumbing", "Appliance", "Other"] as const;
export type EquipmentCategory = typeof EQUIPMENT_CATEGORIES[number];

export interface Equipment {
  id: string;
  owner_id: string;
  name: string;
  category: EquipmentCategory;
  brand_model: string | null;
  purchase_date: string | null;
  warranty_until: string | null;
  next_service_date: string | null;
  archived: boolean;
}
export interface ServiceRecord {
  id: string;
  equipment_id: string;
  request_id: string | null;
  service_date: string;
  description: string;
  cost_pkr: number;
  warranty_until: string | null;
}
export interface EquipmentRequest {
  request_id: string;
  equipment_id: string;
  request: { id: string; status: string; created_at: string; provider_id: string } | null;
}

export function localDate(date = new Date()): string {
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}
export function reminderStatus(due: string | null, today = localDate()): "overdue" | "due-soon" | "scheduled" | "unset" {
  if (!due) return "unset";
  const days = (Date.parse(due) - Date.parse(today)) / 86400000;
  return days < 0 ? "overdue" : days <= 14 ? "due-soon" : "scheduled";
}
export function formatPkr(value: number): string {
  // CLDR versions disagree on PKR's default decimal count. Specify both bounds
  // so SSR and newer browsers render identical text during hydration.
  return new Intl.NumberFormat("en-PK", { style: "currency", currency: "PKR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}
export const equipmentServiceCategory: Record<EquipmentCategory, string> = {
  AC: "AC Technician", Electrical: "Electrician", "UPS / Solar": "UPS / Solar Technician",
  Plumbing: "Plumber", Appliance: "Appliance Technician", Other: "Home Maintenance",
};
