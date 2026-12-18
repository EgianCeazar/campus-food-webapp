using System.ComponentModel.DataAnnotations;

namespace CampusFood.Api.Models;

// JSON bodies the API accepts. [ApiController] checks these attributes before
// the action runs and answers 400 with the first message (see Program.cs).

public sealed record LoginRequest(
    [Required(ErrorMessage = "Enter your email."), EmailAddress(ErrorMessage = "Enter a valid email."), MaxLength(100)]
    string Email,
    [Required(ErrorMessage = "Enter your password."), MaxLength(200)]
    string Password);

public sealed record RegisterRequest(
    [Required(ErrorMessage = "Enter your full name."), MaxLength(100)]
    string FullName,
    [Required(ErrorMessage = "Enter your email."), EmailAddress(ErrorMessage = "Enter a valid email."), MaxLength(100)]
    string Email,
    [RegularExpression(@"^\d{4}-\d{5}-[A-Z]{2}-\d$", ErrorMessage = "Student number looks like 2023-00123-MN-0.")]
    string? StudentNo,
    [RegularExpression(@"^09\d{9}$", ErrorMessage = "Mobile number is 11 digits and starts with 09.")]
    string? MobileNo,
    [Required(ErrorMessage = "Choose a password."), MinLength(8, ErrorMessage = "Password needs at least 8 characters."), MaxLength(72)]
    string Password);

public sealed record AddToCartRequest(
    [Range(1, int.MaxValue, ErrorMessage = "Choose an item.")] int ItemId,
    [Range(1, 10, ErrorMessage = "Quantity must be 1 to 10.")] int Quantity);

public sealed record UpdateCartRequest(
    [Range(1, 10, ErrorMessage = "Quantity must be 1 to 10.")] int Quantity);

public sealed record CheckoutRequest(
    [Range(1, int.MaxValue, ErrorMessage = "Choose a stall.")] int VendorId,
    [Required, RegularExpression("^(gcash|cash)$", ErrorMessage = "Payment method must be GCash or cash.")] string Method,
    [Required(ErrorMessage = "Choose a pickup time.")] DateTime? PickupTime);

public sealed record GcashRequest(
    [Required, RegularExpression(@"^\d{13}$", ErrorMessage = "A GCash reference number has exactly 13 digits.")] string RefNo,
    [Required, RegularExpression(@"^09\d{9}$", ErrorMessage = "Your GCash number is 11 digits and starts with 09.")] string PayerMobile);

public sealed record CancelRequest(
    [MaxLength(200, ErrorMessage = "Keep the reason under 200 characters.")] string? Reason);

public sealed record MenuItemRequest(
    [Required(ErrorMessage = "Enter the item name."), MaxLength(80, ErrorMessage = "Item name is at most 80 characters.")]
    string ItemName,
    [MaxLength(255, ErrorMessage = "Description is at most 255 characters.")]
    string? Description,
    [Range(1, int.MaxValue, ErrorMessage = "Choose a category.")] int CategoryId,
    [Range(typeof(decimal), "0.01", "99999", ErrorMessage = "Price must be more than 0.")] decimal Price,
    [Range(0, 1000, ErrorMessage = "Daily servings must be 0 to 1000.")] int DailyServings,
    [Range(0, 1000, ErrorMessage = "Servings left must be 0 to 1000.")] int StockQty,
    bool IsAvailable);

public sealed record StatusRequest(
    [Required, RegularExpression("^(Preparing|Ready|Completed|Unclaimed)$", ErrorMessage = "Unknown status.")]
    string Status);

public sealed record CashRequest(
    [Range(typeof(decimal), "0", "100000", ErrorMessage = "Enter the cash received.")] decimal AmountTendered);
