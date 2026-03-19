import { AgentRow } from './models';
import 'express-session';

declare global {
  namespace Express {
    interface Request {
      agent?: AgentRow;
    }
  }
}

declare module 'express-session' {
  interface SessionData {
    isAdmin?: boolean;
  }
}

export {};
