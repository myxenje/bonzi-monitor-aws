CREATE DATABASE IF NOT EXISTS bonzi
CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;

USE bonzi;

CREATE TABLE IF NOT EXISTS bonzi_phrases (
  id        INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  category  VARCHAR(20)  NOT NULL,
  text      VARCHAR(255) NOT NULL,
  INDEX idx_category (category)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS bonzi_messages (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username    VARCHAR(30)  NOT NULL,
  message     VARCHAR(280) NOT NULL,
  reply       VARCHAR(255) NOT NULL,
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_created (created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS bonzi_bananas (
  username    VARCHAR(30) PRIMARY KEY,
  bananas     INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
              ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_bananas (bananas)
) ENGINE=InnoDB;