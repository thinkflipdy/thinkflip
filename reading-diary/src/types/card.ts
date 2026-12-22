export interface DrawnCard {
  id: number;
  cardNumber: number;
  category: string;
  prompt: string;
  subPrompt: string;
}

export interface DrawCardResponse {
  card: DrawnCard;
  source: "supabase" | "demo";
}

export interface QrAuthStatusResponse {
  required: boolean;
  authenticated: boolean;
  mode: "supabase" | "demo";
  buyerLabel?: string;
  notionTemplateUrl?: string | null;
}
