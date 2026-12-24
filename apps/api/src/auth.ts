import jwt from "jsonwebtoken";
import { Request, Response, NextFunction } from "express";
import { pool } from "./db";

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";

export interface AuthUser {
  id: string;
  email: string | null;
  name: string;
  city: string;
  address: string;
  diet: "veg" | "nonveg" | "jain" | "eggetarian";
  allergens: string[];
  budget: number;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

export function signToken(userId: string): string {
  return jwt.sign({ sub: userId }, JWT_SECRET, { expiresIn: "7d" });
}

export function verifyToken(token: string): { sub: string } {
  return jwt.verify(token, JWT_SECRET) as { sub: string };
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing Bearer token" });
  }
  try {
    const token = header.slice(7);
    const payload = verifyToken(token);
    const { rows } = await pool.query(
      `SELECT id, email, name, city, address, diet, allergens, budget FROM users WHERE id = $1`,
      [payload.sub]
    );
    if (!rows[0]) {
      return res.status(401).json({ error: "User not found" });
    }
    req.user = rows[0];
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}