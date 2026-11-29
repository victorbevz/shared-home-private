export type Profile = {
  id: string;
  display_name: string;
};

export type Home = {
  id: string;
  name: string;
  currency: string;
  time_zone: string;
};

export type Member = {
  id: string;
  user_id: string;
  display_name: string;
  role: "owner" | "member";
  is_active: boolean;
};

export type Invite = {
  id: string;
  home_id: string;
  token?: string | null;
  expires_at: string;
  revoked_at: string | null;
  redeemed_at: string | null;
  created_at: string;
};

export type ListResponse<T> = {
  items: T[];
  next_cursor: string | null;
};

export type ExpenseShare = {
  user_id: string;
  amount_minor: number;
};

export type Expense = {
  id: string;
  home_id: string;
  title: string;
  description: string | null;
  category: string | null;
  amount_minor: number;
  currency: string;
  spent_on: string;
  payer_id: string;
  created_by: string;
  created_at: string;
  shares: ExpenseShare[];
  reversed: boolean;
  bill_id: string | null;
};

export type BalanceItem = {
  user_id: string;
  display_name: string;
  is_active: boolean;
  paid_minor: number;
  owed_minor: number;
  sent_minor: number;
  received_minor: number;
  net_minor: number;
};

export type BalanceSuggestion = {
  from_user_id: string;
  to_user_id: string;
  amount_minor: number;
};

export type BalanceSummary = {
  items: BalanceItem[];
  suggestions: BalanceSuggestion[];
  total_expenses_minor: number;
  total_settlements_minor: number;
  member_count: number;
};

export type Settlement = {
  id: string;
  home_id: string;
  sender_id: string;
  recipient_id: string;
  amount_minor: number;
  currency: string;
  created_by: string;
  created_at: string;
};

export type ShoppingItem = {
  id: string;
  home_id: string;
  name: string;
  quantity: string | null;
  purchased: boolean;
  purchased_at: string | null;
  archived: boolean;
  archived_at: string | null;
  created_by: string;
  created_at: string;
};

export type HouseholdTask = {
  id: string;
  home_id: string;
  title: string;
  description: string | null;
  assignee_id: string | null;
  due_date: string | null;
  completed: boolean;
  completed_at: string | null;
  archived: boolean;
  archived_at: string | null;
  created_by: string;
  created_at: string;
};

export type DashboardActivity = {
  kind: "expense" | "settlement" | "shopping" | "task";
  id: string;
  title: string;
  at: string;
};

export type DashboardSummary = {
  home_id: string;
  currency: string;
  balance_minor: number;
  total_expenses_minor: number;
  total_settlements_minor: number;
  settlement_count: number;
  last_settlement_at: string | null;
  member_count: number;
  balances: Array<{
    user_id: string;
    display_name: string;
    net_minor: number;
    is_active: boolean;
  }>;
  open_shopping_count: number;
  purchased_shopping_count: number;
  open_task_count: number;
  completed_task_count: number;
  task_total_count: number;
  upcoming_task_count: number;
  overdue_task_count: number;
  recent_activity: DashboardActivity[];
  shopping_items: Array<{
    id: string;
    name: string;
    quantity: string | null;
    purchased: boolean;
  }>;
  tasks: Array<{
    id: string;
    title: string;
    due_date: string | null;
    assignee_id: string | null;
    completed: boolean;
    is_overdue: boolean;
  }>;
};

export type Bill = {
  id: string;
  home_id: string;
  title: string;
  amount_minor: number;
  currency: string;
  cadence_days: number;
  next_due_date: string;
  created_by: string;
};

export type BillCharge = {
  id: string;
  expense_id: string;
  bill_id: string;
  next_due_date: string;
};

export type CalendarEvent = {
  id: string;
  home_id: string;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string;
  archived: boolean;
  created_by: string;
};

export type InventoryItem = {
  id: string;
  home_id: string;
  name: string;
  quantity: string | null;
  added_to_shopping_at: string | null;
  created_by: string;
};

export type RotationDuty = {
  id: string;
  home_id: string;
  title: string;
  member_ids: string[];
  current_user_id: string;
  entries: RotationEntry[];
};

export type RotationEntry = {
  id: string;
  duty_id: string;
  sequence: number;
  user_id: string;
  assigned_at: string;
};
