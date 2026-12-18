using System.Security.Claims;
using CampusFood.Api.Data;
using CampusFood.Api.Infrastructure;
using CampusFood.Api.Models;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CampusFood.Api.Controllers;

/// <summary>Log in, log out, register and "who am I". Sign-in uses an HttpOnly cookie.</summary>
[ApiController]
[Route("api/auth")]
public sealed class AuthController(CampusFoodContext db) : ControllerBase
{
    // A bcrypt hash of a random password, made once at startup: checked when
    // the email is unknown, so a wrong email takes as long as a wrong password.
    private static readonly string DummyHash = BCrypt.Net.BCrypt.HashPassword(Guid.NewGuid().ToString(), workFactor: 10);

    // POST /api/auth/login  { email, password }  ->  200 { user } | 401
    [HttpPost("login")]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> Login(LoginRequest req)
    {
        // The account's hash is read through sp_get_login: this API's database
        // account cannot SELECT emails or password hashes from users.
        var row = await db.CallAsync("sp_get_login", [req.Email.Trim().ToLowerInvariant()], outCount: 6);
        var hash = row[4] as string;
        var ok = BCrypt.Net.BCrypt.Verify(req.Password, hash ?? DummyHash) && hash is not null;
        if (!ok)
        {
            return ApiErrors.Result(401, "Wrong email or password.");
        }
        if (row[3] is false)
        {
            return ApiErrors.Result(403, "This account is turned off. Please contact the cafeteria office.");
        }

        var user = new { userId = (int)row[0]!, fullName = (string)row[1]!, role = (string)row[2]!, vendorId = row[5] as int? };
        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, user.userId.ToString()),
            new(ClaimTypes.Name, user.fullName),
            new(ClaimTypes.Role, user.role),
        };
        if (user.vendorId is int vid)
        {
            claims.Add(new Claim(CurrentUser.VendorIdClaim, vid.ToString()));
        }
        await HttpContext.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme,
            new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme)));
        return Ok(user);
    }

    // POST /api/auth/register  { fullName, email, studentNo?, mobileNo?, password }  ->  201 | 400 | 409
    [HttpPost("register")]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> Register(RegisterRequest req)
    {
        // bcrypt, cost 10: the same format as the hashes in the sample data.
        var hash = BCrypt.Net.BCrypt.HashPassword(req.Password, workFactor: 10);
        var row = await db.CallAsync("sp_register_user",
            [req.StudentNo, req.FullName, req.Email, req.MobileNo, hash], outCount: 1);
        return StatusCode(201, new { userId = (int)row[0]!, message = "Account created. You can log in now." });
    }

    // POST /api/auth/logout  ->  204
    [HttpPost("logout")]
    public async Task<IActionResult> Logout()
    {
        await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return NoContent();
    }

    // GET /api/auth/demo-accounts  ->  200 { password, accounts } | 404 when demo mode is off
    // The sample accounts from campus_food.sql, for the login page during the
    // class demo only (Demo__Enabled=true). Off by default.
    [HttpGet("demo-accounts")]
    public IActionResult DemoAccounts([FromServices] IConfiguration config)
    {
        if (!config.GetValue<bool>("Demo:Enabled"))
        {
            return NotFound();
        }
        return Ok(new
        {
            password = config["Demo:Password"] ?? "Campus@2026",
            accounts = new[]
            {
                new { role = "customer", label = "Customer", name = "Ana Reyes", email = "ana.reyes@email.com" },
                new { role = "customer", label = "Customer, cash suspended", name = "Juan Dela Cruz", email = "juan.delacruz@email.com" },
                new { role = "vendor", label = "Night Owl 24/7 Kiosk · open all day", name = "Marco Garcia", email = "marco.garcia@email.com" },
                new { role = "vendor", label = "Kuya Ben's Silogan", name = "Benjamin Cruz", email = "ben.cruz@email.com" },
                new { role = "vendor", label = "Lola Nena's Lutong Bahay", name = "Nena Villanueva", email = "nena.villanueva@email.com" },
                new { role = "vendor", label = "Mang Tonyo's Pancitan", name = "Antonio Ramos", email = "tonyo.ramos@email.com" },
                new { role = "vendor", label = "Sip & Snack Kiosk", name = "Carla Mendoza", email = "carla.mendoza@email.com" },
                new { role = "vendor", label = "Halo-Halo Corner", name = "Rosario Bautista", email = "rosario.bautista@email.com" },
                new { role = "admin", label = "Cafeteria admin", name = "Elena Navarro", email = "admin.elena@email.com" },
            },
        });
    }

    // GET /api/auth/me  ->  200 { user }, or 204 (no content) for a visitor who is not logged in
    // (a visitor is a normal case here, not an error, so the console stays clean).
    [HttpGet("me")]
    public IActionResult Me() => User.Identity?.IsAuthenticated != true ? Ok(null) : Ok(new
    {
        userId = User.UserId(),
        fullName = User.Identity!.Name,
        role = User.FindFirstValue(ClaimTypes.Role),
        vendorId = User.VendorId() is var v && v > 0 ? v : (int?)null,
    });
}
