using System.Threading.RateLimiting;
using CampusFood.Api.Data;
using CampusFood.Api.Infrastructure;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.EntityFrameworkCore;
using Npgsql;

var builder = WebApplication.CreateBuilder(args);

// ---------------------------------------------------------------------------
// 1. Database: EF Core + Npgsql, connection string from configuration only
//    (user secrets locally, an environment variable on the server; never Git).
// ---------------------------------------------------------------------------
var connectionString = builder.Configuration.GetConnectionString("CampusFood");
if (string.IsNullOrWhiteSpace(connectionString))
{
    // On the server the parts come as separate settings (DB_HOST, DB_USER,
    // DB_PASSWORD...), so a password with special characters needs no escaping.
    var cfg = builder.Configuration;
    var host = cfg["DB_HOST"] ?? throw new InvalidOperationException(
        "No database settings. Set ConnectionStrings__CampusFood, or DB_HOST, DB_USER and DB_PASSWORD.");
    connectionString = new NpgsqlConnectionStringBuilder
    {
        Host = host,
        Port = int.TryParse(cfg["DB_PORT"], out var port) ? port : 5432,
        Database = cfg["DB_NAME"] ?? "postgres",
        Username = cfg["DB_USER"],
        Password = cfg["DB_PASSWORD"],
        SearchPath = "campus_food",
        SslMode = Enum.TryParse<SslMode>(cfg["DB_SSLMODE"], ignoreCase: true, out var ssl) ? ssl : SslMode.Require,
    }.ConnectionString;
}

builder.Services.AddDbContext<CampusFoodContext>(options =>
    options.UseNpgsql(connectionString, npgsql =>
        // Retry a dropped connection (the database is hosted far away). Our own
        // transactions are not retried automatically: see Db.InTransactionAsync.
        npgsql.EnableRetryOnFailure(maxRetryCount: 3, maxRetryDelay: TimeSpan.FromSeconds(5), errorCodesToAdd: null)));

// ---------------------------------------------------------------------------
// 2. Sign-in with an HttpOnly cookie. The API answers 401/403 as JSON instead
//    of redirecting to a login page, because the browser calls it with fetch().
// ---------------------------------------------------------------------------
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "cf_auth";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Strict;   // not sent by other sites (CSRF)
        options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
        options.ExpireTimeSpan = TimeSpan.FromHours(8);
        options.SlidingExpiration = true;
        options.Events.OnRedirectToLogin = ctx => ApiErrors.WriteAsync(ctx.HttpContext, 401, "Please log in first.");
        options.Events.OnRedirectToAccessDenied = ctx => ApiErrors.WriteAsync(ctx.HttpContext, 403, "Your account cannot do this.");
    });
builder.Services.AddAuthorization();

// ---------------------------------------------------------------------------
// 3. Controllers, JSON (camelCase) and database errors turned into JSON
// ---------------------------------------------------------------------------
builder.Services.AddControllers(options => options.Filters.Add<DbExceptionFilter>())
    .ConfigureApiBehaviorOptions(options =>
        // A failed [Required] / [Range] / [RegularExpression] check: 400 with the first message.
        options.InvalidModelStateResponseFactory = ctx =>
        {
            var first = ctx.ModelState.Values.SelectMany(v => v.Errors)
                .Select(e => e.ErrorMessage).FirstOrDefault(m => !string.IsNullOrEmpty(m));
            if (first is null || first.StartsWith("The JSON value") || first.Contains("field is required"))
            {
                first = "Some of the values are missing or not valid.";
            }
            return ApiErrors.Result(400, first);
        });

// Login and registration: at most 10 tries a minute per IP address (429 after).
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("auth", http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1) }));
    options.OnRejected = (ctx, _) =>
        new ValueTask(ApiErrors.WriteAsync(ctx.HttpContext, 429, "Too many tries. Please wait a minute."));
});

// Behind Render's proxy: trust X-Forwarded-For / -Proto for the client IP and https.
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownIPNetworks.Clear();
    options.KnownProxies.Clear();
});

var app = builder.Build();
Sql.WebRoot = app.Environment.WebRootPath ?? Path.Combine(AppContext.BaseDirectory, "wwwroot");

app.UseForwardedHeaders();
app.UseExceptionHandler(errorApp => errorApp.Run(ctx =>
    ApiErrors.WriteAsync(ctx, 500, "Something went wrong on our side. Please try again.")));
app.UseStatusCodePages(ctx =>
    ctx.HttpContext.Request.Path.StartsWithSegments("/api")
        ? ApiErrors.WriteAsync(ctx.HttpContext, ctx.HttpContext.Response.StatusCode, "Not found.")
        : Task.CompletedTask);

// Security headers for every response (the frontend loads nothing from other sites).
app.Use(async (ctx, next) =>
{
    var h = ctx.Response.Headers;
    h["X-Content-Type-Options"] = "nosniff";
    h["X-Frame-Options"] = "DENY";
    h["Referrer-Policy"] = "same-origin";
    h["Content-Security-Policy"] =
        "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; " +
        "connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
    await next();
});

// The frontend (HTML, CSS, JS) is served from wwwroot by the same server.
app.UseDefaultFiles();
app.UseStaticFiles();

app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapGet("/health", () => Results.Text("ok"));
// The site's pages (/stall/3, /vendor/sales...) are drawn by the frontend:
// any other path that is not an API call or a file gets index.html.
app.MapFallback("/api/{**rest}", (HttpContext ctx) => ApiErrors.WriteAsync(ctx, 404, "Not found."));
app.MapFallbackToFile("index.html");

app.Run();
