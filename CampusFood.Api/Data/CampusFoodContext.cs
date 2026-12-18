using System;
using System.Collections.Generic;
using CampusFood.Api.Models.Entities;
using Microsoft.EntityFrameworkCore;

namespace CampusFood.Api.Data;

public partial class CampusFoodContext : DbContext
{
    public CampusFoodContext(DbContextOptions<CampusFoodContext> options)
        : base(options)
    {
    }

    public virtual DbSet<CartItem> CartItems { get; set; }

    public virtual DbSet<Category> Categories { get; set; }

    public virtual DbSet<MenuItem> MenuItems { get; set; }

    public virtual DbSet<MenuItemPhoto> MenuItemPhotos { get; set; }

    public virtual DbSet<Order> Orders { get; set; }

    public virtual DbSet<OrderItem> OrderItems { get; set; }

    public virtual DbSet<Payment> Payments { get; set; }

    public virtual DbSet<User> Users { get; set; }

    public virtual DbSet<Vendor> Vendors { get; set; }

    public virtual DbSet<VendorGcashQr> VendorGcashQrs { get; set; }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<CartItem>(entity =>
        {
            entity.HasKey(e => new { e.UserId, e.ItemId }).HasName("pk_cart_items");

            entity.ToTable("cart_items", "campus_food", tb => tb.HasComment("Items waiting in a customer cart"));

            entity.HasIndex(e => e.ItemId, "idx_cart_item");

            entity.Property(e => e.UserId).HasColumnName("user_id");
            entity.Property(e => e.ItemId).HasColumnName("item_id");
            entity.Property(e => e.AddedAt)
                .HasDefaultValueSql("fn_now()")
                .HasColumnType("timestamp(0) without time zone")
                .HasColumnName("added_at");
            entity.Property(e => e.Quantity).HasColumnName("quantity");

            entity.HasOne(d => d.Item).WithMany(p => p.CartItems)
                .HasForeignKey(d => d.ItemId)
                .HasConstraintName("fk_cart_items_item");

            entity.HasOne(d => d.User).WithMany(p => p.CartItems)
                .HasForeignKey(d => d.UserId)
                .HasConstraintName("fk_cart_items_user");
        });

        modelBuilder.Entity<Category>(entity =>
        {
            entity.HasKey(e => e.CategoryId).HasName("pk_categories");

            entity.ToTable("categories", "campus_food", tb => tb.HasComment("Menu categories"));

            entity.HasIndex(e => e.CategoryName, "uq_categories_name").IsUnique();

            entity.Property(e => e.CategoryId).HasColumnName("category_id");
            entity.Property(e => e.CategoryName)
                .HasMaxLength(50)
                .HasColumnName("category_name");
        });

        modelBuilder.Entity<MenuItem>(entity =>
        {
            entity.HasKey(e => e.ItemId).HasName("pk_menu_items");

            entity.ToTable("menu_items", "campus_food", tb => tb.HasComment("Food and drinks offered by each stall"));

            entity.HasIndex(e => e.CategoryId, "idx_menu_category");

            entity.HasIndex(e => new { e.VendorId, e.IsAvailable }, "idx_menu_vendor_available");

            entity.Property(e => e.ItemId).HasColumnName("item_id");
            entity.Property(e => e.CategoryId).HasColumnName("category_id");
            entity.Property(e => e.DailyServings).HasColumnName("daily_servings");
            entity.Property(e => e.Description)
                .HasMaxLength(255)
                .HasColumnName("description");
            entity.Property(e => e.ImagePath)
                .HasMaxLength(255)
                .HasColumnName("image_path");
            entity.Property(e => e.IsArchived).HasColumnName("is_archived");
            entity.Property(e => e.IsAvailable)
                .HasDefaultValue(true)
                .HasColumnName("is_available");
            entity.Property(e => e.ItemName)
                .HasMaxLength(80)
                .HasColumnName("item_name");
            entity.Property(e => e.Price)
                .HasPrecision(8, 2)
                .HasColumnName("price");
            entity.Property(e => e.StockQty).HasColumnName("stock_qty");
            entity.Property(e => e.VendorId).HasColumnName("vendor_id");

            entity.HasOne(d => d.Category).WithMany(p => p.MenuItems)
                .HasForeignKey(d => d.CategoryId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("fk_menu_items_category");

            entity.HasOne(d => d.Vendor).WithMany(p => p.MenuItems)
                .HasForeignKey(d => d.VendorId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("fk_menu_items_vendor");
        });

        modelBuilder.Entity<MenuItemPhoto>(entity =>
        {
            entity.HasKey(e => e.ItemId).HasName("pk_menu_item_photos");

            entity.ToTable("menu_item_photos", "campus_food", tb => tb.HasComment("Food photos uploaded by the stalls"));

            entity.Property(e => e.ItemId)
                .ValueGeneratedNever()
                .HasColumnName("item_id");
            entity.Property(e => e.Image).HasColumnName("image");
            entity.Property(e => e.MimeType)
                .HasMaxLength(20)
                .HasColumnName("mime_type");
            entity.Property(e => e.UploadedAt)
                .HasDefaultValueSql("fn_now()")
                .HasColumnType("timestamp(0) without time zone")
                .HasColumnName("uploaded_at");

            entity.HasOne(d => d.Item).WithOne(p => p.MenuItemPhoto)
                .HasForeignKey<MenuItemPhoto>(d => d.ItemId)
                .HasConstraintName("fk_menu_item_photos");
        });

        modelBuilder.Entity<Order>(entity =>
        {
            entity.HasKey(e => e.OrderId).HasName("pk_orders");

            entity.ToTable("orders", "campus_food", tb => tb.HasComment("Customer orders"));

            entity.HasIndex(e => new { e.OrderStatus, e.CreatedAt }, "idx_orders_status_created");

            entity.HasIndex(e => new { e.UserId, e.OrderStatus }, "idx_orders_user_status");

            entity.HasIndex(e => new { e.VendorId, e.OrderStatus, e.CreatedAt }, "idx_orders_vendor_queue");

            entity.Property(e => e.OrderId).HasColumnName("order_id");
            entity.Property(e => e.CancelReason)
                .HasMaxLength(255)
                .HasColumnName("cancel_reason");
            entity.Property(e => e.CancelledBy)
                .HasMaxLength(10)
                .HasColumnName("cancelled_by");
            entity.Property(e => e.CreatedAt)
                .HasDefaultValueSql("fn_now()")
                .HasColumnType("timestamp(0) without time zone")
                .HasColumnName("created_at");
            entity.Property(e => e.OrderStatus)
                .HasMaxLength(10)
                .HasDefaultValueSql("'Pending'::character varying")
                .HasColumnName("order_status");
            entity.Property(e => e.PickupTime)
                .HasColumnType("timestamp(0) without time zone")
                .HasColumnName("pickup_time");
            entity.Property(e => e.TotalAmount)
                .HasPrecision(10, 2)
                .HasColumnName("total_amount");
            entity.Property(e => e.UpdatedAt)
                .HasDefaultValueSql("fn_now()")
                .HasColumnType("timestamp(0) without time zone")
                .HasColumnName("updated_at");
            entity.Property(e => e.UserId).HasColumnName("user_id");
            entity.Property(e => e.VendorId).HasColumnName("vendor_id");

            entity.HasOne(d => d.User).WithMany(p => p.Orders)
                .HasForeignKey(d => d.UserId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("fk_orders_user");

            entity.HasOne(d => d.Vendor).WithMany(p => p.Orders)
                .HasForeignKey(d => d.VendorId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("fk_orders_vendor");
        });

        modelBuilder.Entity<OrderItem>(entity =>
        {
            entity.HasKey(e => new { e.OrderId, e.ItemId }).HasName("pk_order_items");

            entity.ToTable("order_items", "campus_food", tb => tb.HasComment("Lines of each order"));

            entity.HasIndex(e => e.ItemId, "idx_order_items_item");

            entity.Property(e => e.OrderId).HasColumnName("order_id");
            entity.Property(e => e.ItemId).HasColumnName("item_id");
            entity.Property(e => e.LineTotal)
                .HasPrecision(10, 2)
                .HasComputedColumnSql("((quantity)::numeric * unit_price)", true)
                .HasColumnName("line_total");
            entity.Property(e => e.Quantity).HasColumnName("quantity");
            entity.Property(e => e.UnitPrice)
                .HasPrecision(8, 2)
                .HasColumnName("unit_price");

            entity.HasOne(d => d.Item).WithMany(p => p.OrderItems)
                .HasForeignKey(d => d.ItemId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("fk_order_items_item");

            entity.HasOne(d => d.Order).WithMany(p => p.OrderItems)
                .HasForeignKey(d => d.OrderId)
                .HasConstraintName("fk_order_items_order");
        });

        modelBuilder.Entity<Payment>(entity =>
        {
            entity.HasKey(e => e.PaymentId).HasName("pk_payments");

            entity.ToTable("payments", "campus_food", tb => tb.HasComment("One payment record per order"));

            entity.HasIndex(e => e.VerifiedBy, "idx_payments_verifier");

            entity.HasIndex(e => e.GcashRefNo, "uq_payments_gcash_ref").IsUnique();

            entity.HasIndex(e => e.OrderId, "uq_payments_order").IsUnique();

            entity.Property(e => e.PaymentId).HasColumnName("payment_id");
            entity.Property(e => e.Amount)
                .HasPrecision(10, 2)
                .HasColumnName("amount");
            entity.Property(e => e.AmountTendered)
                .HasPrecision(10, 2)
                .HasColumnName("amount_tendered");
            entity.Property(e => e.ChangeGiven)
                .HasPrecision(10, 2)
                .HasComputedColumnSql("(amount_tendered - amount)", true)
                .HasColumnName("change_given");
            entity.Property(e => e.GcashRefNo)
                .HasMaxLength(13)
                .IsFixedLength()
                .HasColumnName("gcash_ref_no");
            entity.Property(e => e.Method)
                .HasMaxLength(5)
                .HasColumnName("method");
            entity.Property(e => e.OrderId).HasColumnName("order_id");
            entity.Property(e => e.PaidAt)
                .HasColumnType("timestamp(0) without time zone")
                .HasColumnName("paid_at");
            entity.Property(e => e.PayerMobile)
                .HasMaxLength(11)
                .HasColumnName("payer_mobile");
            entity.Property(e => e.PaymentStatus)
                .HasMaxLength(10)
                .HasDefaultValueSql("'Pending'::character varying")
                .HasColumnName("payment_status");
            entity.Property(e => e.RefundedAt)
                .HasColumnType("timestamp(0) without time zone")
                .HasColumnName("refunded_at");
            entity.Property(e => e.VerifiedBy).HasColumnName("verified_by");

            entity.HasOne(d => d.Order).WithOne(p => p.Payment)
                .HasForeignKey<Payment>(d => d.OrderId)
                .HasConstraintName("fk_payments_order");

            entity.HasOne(d => d.VerifiedByNavigation).WithMany(p => p.Payments)
                .HasForeignKey(d => d.VerifiedBy)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("fk_payments_verifier");
        });

        modelBuilder.Entity<User>(entity =>
        {
            entity.HasKey(e => e.UserId).HasName("pk_users");

            entity.ToTable("users", "campus_food", tb => tb.HasComment("Accounts of customers, vendor staff and administrators"));

            entity.HasIndex(e => e.Email, "uq_users_email").IsUnique();

            entity.HasIndex(e => e.StudentNo, "uq_users_student_no").IsUnique();

            entity.Property(e => e.UserId).HasColumnName("user_id");
            entity.Property(e => e.CreatedAt)
                .HasDefaultValueSql("fn_now()")
                .HasColumnType("timestamp(0) without time zone")
                .HasColumnName("created_at");
            entity.Property(e => e.Email)
                .HasMaxLength(100)
                .HasColumnName("email");
            entity.Property(e => e.FullName)
                .HasMaxLength(100)
                .HasColumnName("full_name");
            entity.Property(e => e.IsActive)
                .HasDefaultValue(true)
                .HasColumnName("is_active");
            entity.Property(e => e.MobileNo)
                .HasMaxLength(11)
                .HasColumnName("mobile_no");
            entity.Property(e => e.PasswordHash)
                .HasMaxLength(60)
                .IsFixedLength()
                .HasColumnName("password_hash");
            entity.Property(e => e.PenaltyWaivedAt)
                .HasColumnType("timestamp(0) without time zone")
                .HasColumnName("penalty_waived_at");
            entity.Property(e => e.Role)
                .HasMaxLength(10)
                .HasDefaultValueSql("'customer'::character varying")
                .HasColumnName("role");
            entity.Property(e => e.StudentNo)
                .HasMaxLength(20)
                .HasColumnName("student_no");
        });

        modelBuilder.Entity<Vendor>(entity =>
        {
            entity.HasKey(e => e.VendorId).HasName("pk_vendors");

            entity.ToTable("vendors", "campus_food", tb => tb.HasComment("Campus food stalls"));

            entity.HasIndex(e => e.StallName, "uq_vendors_name").IsUnique();

            entity.HasIndex(e => e.OwnerUserId, "uq_vendors_owner").IsUnique();

            entity.Property(e => e.VendorId).HasColumnName("vendor_id");
            entity.Property(e => e.ClosesAt)
                .HasPrecision(0)
                .HasColumnName("closes_at");
            entity.Property(e => e.GcashName)
                .HasMaxLength(100)
                .HasColumnName("gcash_name");
            entity.Property(e => e.GcashNumber)
                .HasMaxLength(11)
                .HasColumnName("gcash_number");
            entity.Property(e => e.IsOpen)
                .HasDefaultValue(true)
                .HasColumnName("is_open");
            entity.Property(e => e.Location)
                .HasMaxLength(100)
                .HasColumnName("location");
            entity.Property(e => e.OpensAt)
                .HasPrecision(0)
                .HasColumnName("opens_at");
            entity.Property(e => e.OwnerUserId).HasColumnName("owner_user_id");
            entity.Property(e => e.PausedUntil)
                .HasColumnType("timestamp(0) without time zone")
                .HasColumnName("paused_until");
            entity.Property(e => e.PrepMinutes)
                .HasDefaultValue((short)10)
                .HasColumnName("prep_minutes");
            entity.Property(e => e.SlotCapacity).HasColumnName("slot_capacity");
            entity.Property(e => e.StallName)
                .HasMaxLength(80)
                .HasColumnName("stall_name");

            entity.HasOne(d => d.OwnerUser).WithOne(p => p.Vendor)
                .HasForeignKey<Vendor>(d => d.OwnerUserId)
                .OnDelete(DeleteBehavior.Restrict)
                .HasConstraintName("fk_vendors_owner");
        });

        modelBuilder.Entity<VendorGcashQr>(entity =>
        {
            entity.HasKey(e => e.VendorId).HasName("pk_vendor_gcash_qr");

            entity.ToTable("vendor_gcash_qr", "campus_food", tb => tb.HasComment("GCash QR codes uploaded by the stalls"));

            entity.Property(e => e.VendorId)
                .ValueGeneratedNever()
                .HasColumnName("vendor_id");
            entity.Property(e => e.Image).HasColumnName("image");
            entity.Property(e => e.MimeType)
                .HasMaxLength(20)
                .HasColumnName("mime_type");
            entity.Property(e => e.UploadedAt)
                .HasDefaultValueSql("fn_now()")
                .HasColumnType("timestamp(0) without time zone")
                .HasColumnName("uploaded_at");

            entity.HasOne(d => d.Vendor).WithOne(p => p.VendorGcashQr)
                .HasForeignKey<VendorGcashQr>(d => d.VendorId)
                .HasConstraintName("fk_vendor_gcash_qr");
        });

        OnModelCreatingPartial(modelBuilder);
    }

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder);
}
