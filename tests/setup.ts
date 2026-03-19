import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

const envTestPath = path.resolve('.env.test');
if (!fs.existsSync(envTestPath)) {
  // Fall back to .env.example for CI / first-run
  const fallback = path.resolve('.env.example');
  if (fs.existsSync(fallback)) {
    dotenv.config({ path: fallback });
  } else {
    throw new Error('Missing .env.test (and no .env.example fallback). Copy .env.example to .env.test and configure for testing.');
  }
} else {
  dotenv.config({ path: envTestPath });
}

process.env.NODE_ENV = 'test';
