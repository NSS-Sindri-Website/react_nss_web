-- Run separately in each empty NSS database. No global objects or other schemas.
CREATE TABLE IF NOT EXISTS nss_documents (
  workspace VARCHAR(35) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  collection_name VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  document_id VARCHAR(150) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  document_json LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  audit_at VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL,
  PRIMARY KEY (workspace,collection_name,document_id),
  KEY nss_audit_page (workspace,collection_name,audit_at,document_id),
  CHECK (JSON_VALID(document_json))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS nss_request_nonce (
  nonce CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  expires_at BIGINT NOT NULL,
  KEY nss_nonce_expiry(expires_at)
) ENGINE=InnoDB;
