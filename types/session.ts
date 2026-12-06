export interface SessionFlashMessage {
  id: string;
  message: string;
  category: string;
  createdAt: number;
}

export interface AppSessionData {
  authenticated?: boolean;
  csrf?: string;
  flashes?: SessionFlashMessage[];
}
