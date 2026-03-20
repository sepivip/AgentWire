-- Rename owner_chat_id to owner_telegram_id for clarity
ALTER TABLE agents RENAME COLUMN owner_chat_id TO owner_telegram_id;
