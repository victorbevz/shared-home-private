export type FormField = {
  name: string;
  label: string;
  type: "text" | "number" | "date" | "datetime-local" | "textarea" | "member" | "members";
  required?: boolean;
  placeholder?: string;
  minor?: boolean;
  initial?: string;
  hint?: string;
  choices?: string[];
  group?: "primary" | "details";
};

export type FormConfig = {
  title: string;
  subtitle: string;
  listHref: (homeId: string) => string;
  endpoint: (homeId: string, entityId?: string) => string;
  method: "POST" | "PATCH";
  idempotent?: boolean;
  fields: FormField[];
};

const today = () => new Date().toISOString().slice(0, 10);

export const forms: Record<string, FormConfig> = {
  expenses: {
    title: "New expense",
    subtitle: "Record a shared purchase and split it equally.",
    listHref: (id) => `/homes/${id}/expenses`,
    endpoint: (id, entityId) => `/homes/${id}/expenses${entityId ? `/${entityId}` : ""}`,
    method: "POST",
    idempotent: true,
    fields: [
      { name: "amount", label: "Amount", type: "number", required: true, minor: true, hint: "Split equally between all active members." },
      { name: "title", label: "Title", type: "text", required: true, placeholder: "What was purchased?" },
      { name: "payer_id", label: "Paid by", type: "member", required: true, hint: "Defaults to you." },
      { name: "spent_on", label: "Date", type: "date", required: true, initial: today(), group: "details" },
      { name: "category", label: "Category", type: "text", group: "details", choices: ["Groceries", "Rent", "Utilities", "Transport", "Dining", "Health", "Other"] },
      { name: "description", label: "Note", type: "textarea", group: "details" },
    ],
  },
  settlements: {
    title: "New payment",
    subtitle: "Settle up with another member.",
    listHref: (id) => `/homes/${id}/expenses`,
    endpoint: (id) => `/homes/${id}/settlements`,
    method: "POST",
    idempotent: true,
    fields: [
      { name: "amount", label: "Amount", type: "number", required: true, minor: true, hint: "Enter a positive amount in household currency." },
      { name: "recipient_id", label: "Pay to", type: "member", required: true },
    ],
  },
  tasks: {
    title: "New task",
    subtitle: "Add something the household needs to do.",
    listHref: (id) => `/homes/${id}/tasks`,
    endpoint: (id, entityId) => `/homes/${id}/tasks${entityId ? `/${entityId}` : ""}`,
    method: "POST",
    fields: [
      { name: "title", label: "Title", type: "text", required: true },
      { name: "assignee_id", label: "Assignee", type: "member" },
      { name: "due_date", label: "Due date", type: "date" },
      { name: "description", label: "Note", type: "textarea", group: "details" },
    ],
  },
  shopping: {
    title: "New item",
    subtitle: "Add an item to the household shopping list.",
    listHref: (id) => `/homes/${id}/shopping`,
    endpoint: (id, entityId) => `/homes/${id}/shopping${entityId ? `/${entityId}` : ""}`,
    method: "POST",
    fields: [
      { name: "name", label: "Item", type: "text", required: true },
      { name: "quantity", label: "Quantity", type: "text" },
    ],
  },
  bills: {
    title: "New bill",
    subtitle: "Track a recurring household payment.",
    listHref: (id) => `/homes/${id}/expenses`,
    endpoint: (id) => `/homes/${id}/bills`,
    method: "POST",
    fields: [
      { name: "amount", label: "Amount", type: "number", required: true, minor: true, hint: "Charged as an equal-split expense when recorded." },
      { name: "title", label: "Title", type: "text", required: true },
      { name: "cadence_days", label: "Repeat every (days)", type: "number", required: true, initial: "30" },
      { name: "next_due_date", label: "Next due date", type: "date", required: true, initial: today(), group: "details" },
    ],
  },
  calendar: {
    title: "New event",
    subtitle: "Add an event to the shared calendar.",
    listHref: (id) => `/homes/${id}/calendar`,
    endpoint: (id, entityId) => `/homes/${id}/calendar${entityId ? `/${entityId}` : ""}`,
    method: "POST",
    fields: [
      { name: "title", label: "Title", type: "text", required: true },
      { name: "starts_at", label: "Starts", type: "datetime-local", required: true },
      { name: "ends_at", label: "Ends", type: "datetime-local", required: true },
      { name: "description", label: "Note", type: "textarea", group: "details" },
    ],
  },
  inventory: {
    title: "New supply",
    subtitle: "Record something kept at home.",
    listHref: (id) => `/homes/${id}/inventory`,
    endpoint: (id) => `/homes/${id}/inventory`,
    method: "POST",
    fields: [
      { name: "name", label: "Supply", type: "text", required: true },
      { name: "quantity", label: "Quantity", type: "text" },
    ],
  },
  invites: {
    title: "New invitation",
    subtitle: "Create a link for someone to join this household.",
    listHref: (id) => `/homes/${id}/settings`,
    endpoint: (id) => `/homes/${id}/invites`,
    method: "POST",
    fields: [
      { name: "ttl_hours", label: "Valid for (hours)", type: "number", required: true, initial: "168" },
    ],
  },
  rotations: {
    title: "New rotation",
    subtitle: "Choose the order of responsibility.",
    listHref: (id) => `/homes/${id}/rotations`,
    endpoint: (id) => `/homes/${id}/rotations`,
    method: "POST",
    fields: [
      { name: "title", label: "Title", type: "text", required: true },
      { name: "member_ids", label: "Order", type: "members", required: true },
    ],
  },
};
