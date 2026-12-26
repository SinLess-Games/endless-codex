ALTER TABLE `auth_totp_factors` ADD `enrollment_session_id` text;--> statement-breakpoint
ALTER TABLE `auth_totp_factors` ADD `enrollment_password_revision` integer;--> statement-breakpoint
ALTER TABLE `auth_totp_factors` ADD `confirmation_id` text;--> statement-breakpoint
ALTER TABLE `auth_web_sessions` ADD `mfa_verified_factor_id` text;