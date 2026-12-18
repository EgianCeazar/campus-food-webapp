using System.Security.Claims;

namespace CampusFood.Api.Infrastructure;

/// <summary>Reads the signed-in user from the auth cookie's claims.</summary>
public static class CurrentUser
{
    public const string VendorIdClaim = "vendor_id";

    public static int UserId(this ClaimsPrincipal user) =>
        int.Parse(user.FindFirstValue(ClaimTypes.NameIdentifier)!);

    /// <summary>The stall a vendor account runs; 0 for other accounts.</summary>
    public static int VendorId(this ClaimsPrincipal user) =>
        int.TryParse(user.FindFirstValue(VendorIdClaim), out var id) ? id : 0;
}
