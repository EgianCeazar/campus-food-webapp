-- =====================================================================
--  CAMPUS FOOD ORDERING SYSTEM  -  Database account for the ASP.NET Core API
--  Run AFTER campus_food.sql, as the database owner (on Supabase: "postgres"),
--  and again after every full rebuild (a rebuild re-creates the tables,
--  which removes these grants).
--
--  The ASP.NET Core API (folder CampusFood.Api/) uses Entity Framework Core.
--  EF Core reads tables with LINQ and writes simple rows itself (Add /
--  Update / Remove + SaveChangesAsync). The account gets only what the API
--  needs (least privilege):
--    - read the tables behind the menu, the cart and the orders
--    - insert / update / delete cart lines (its own cart only, checked in C#)
--    - insert and update menu items (a stall's own menu only, checked in C#;
--      "delete" archives the item, so order history stays intact)
--    - checkout, payments and order status still go through the stored
--      procedures, which lock rows and apply the business rules
--  The triggers and CHECK constraints protect every write, whichever
--  application makes it. Trigger functions run with the caller's rights,
--  so the account may also insert audit rows and read a user's role.
--
--  It starts with NO password. Set one before the API can log in:
--      ALTER ROLE app_api PASSWORD '<a long random password>';
-- =====================================================================
SET search_path = campus_food;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_api') THEN
        CREATE ROLE app_api LOGIN;
    END IF;
END $$;
ALTER ROLE app_api SET search_path = campus_food;
ALTER ROLE app_api SET timezone = 'Asia/Manila';

GRANT USAGE ON SCHEMA campus_food TO app_api;

-- Read: what the API shows (LINQ queries)
GRANT SELECT ON vendors, categories, menu_items, cart_items,
                orders, order_items, payments,
                menu_item_photos, vendor_gcash_qr TO app_api;
-- users: names and roles only, never e-mails or password hashes
-- (login goes through sp_get_login). The cart trigger reads the role.
GRANT SELECT (user_id, full_name, role) ON users TO app_api;

-- Write: EF Core's own Add / Update / Remove
GRANT INSERT, UPDATE, DELETE ON cart_items TO app_api;
GRANT INSERT ON menu_items TO app_api;
GRANT UPDATE (category_id, item_name, description, price, daily_servings,
              stock_qty, is_available, is_archived) ON menu_items TO app_api;
GRANT USAGE ON SEQUENCE menu_items_item_id_seq TO app_api;

-- Audit triggers write here; the table itself refuses UPDATE and DELETE.
GRANT INSERT ON audit_log TO app_api;
GRANT USAGE ON SEQUENCE audit_log_log_id_seq TO app_api;

-- Helper functions used by the API and inside the triggers
GRANT EXECUTE ON FUNCTION fn_now(), fn_app_user(), fn_set_app_user(integer),
                          fn_can_manage_stall(integer, integer) TO app_api;

-- Money, stock and order life cycle: stored procedures only
GRANT EXECUTE ON PROCEDURE
    sp_get_login, sp_register_user,
    sp_checkout, sp_submit_gcash, sp_confirm_gcash,
    sp_update_order_status, sp_collect_cash, sp_cancel_order
    TO app_api;

-- Stall owner and admin actions: stored procedures only. Each one checks that
-- the user may manage that stall (or is an admin) and writes the audit log.
GRANT EXECUTE ON PROCEDURE
    sp_change_password,
    sp_pause_stall, sp_set_stall_open, sp_set_order_limits, sp_update_stall,
    sp_set_stock, sp_update_menu_item,
    sp_set_item_photo, sp_remove_item_photo, sp_set_item_picture,
    sp_set_gcash_qr, sp_remove_gcash_qr,
    sp_lift_penalty
    TO app_api;

-- Read: the views the site's pages are built from. A view runs with its
-- owner's rights, so the API sees only the columns each view chooses to show.
GRANT SELECT ON
    vw_user_profile, vw_public_menu, vw_customer_cart, vw_customer_orders,
    vw_order_receipt, vw_vendor_order_queue, vw_vendor_order_history,
    vw_payment_receipts, vw_audit_trail, vw_stalls, vw_vendor_menu,
    vw_categories, vw_pickup_slot_load, vw_menu_item_photos, vw_gcash_qr,
    vw_report_best_sellers, vw_report_peak_hours, vw_report_stall_revenue,
    vw_report_no_show_rate, vw_report_item_sales_daily, vw_report_stall_hourly
    TO app_api;
