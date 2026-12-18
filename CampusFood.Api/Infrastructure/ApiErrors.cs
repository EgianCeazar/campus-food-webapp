using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace CampusFood.Api.Infrastructure;

/// <summary>Every error the API returns has the same JSON shape: { "error": "..." }.</summary>
public static class ApiErrors
{
    public static Task WriteAsync(HttpContext ctx, int status, string message)
    {
        ctx.Response.StatusCode = status;
        return ctx.Response.WriteAsJsonAsync(new { error = message });
    }

    public static ObjectResult Result(int status, string message) =>
        new(new { error = message }) { StatusCode = status };
}

/// <summary>
/// Turns errors raised by PostgreSQL into HTTP answers the frontend can show.
///   45000 = a business rule in a procedure or trigger (RAISE EXCEPTION ... ERRCODE '45000')
///           -> 409 Conflict when it is about the current state (stock, status, closed stall),
///              400 otherwise. The message was written for the end user.
///   23505 unique violation -> 409, 23514 / 23502 / 22xxx invalid data -> 400.
/// Anything else is logged and becomes a plain 500.
/// </summary>
public sealed class DbExceptionFilter(ILogger<DbExceptionFilter> logger) : IExceptionFilter
{
    private static readonly string[] ConflictWords =
        ["left", "unavailable", "closed", "busy", "full", "already", "status", "active orders",
         "cannot be", "must be paid", "not taking", "suspended", "only be marked"];

    public void OnException(ExceptionContext context)
    {
        var pg = context.Exception switch
        {
            PostgresException p => p,
            DbUpdateException { InnerException: PostgresException p } => p,
            InvalidOperationException { InnerException: PostgresException p } => p,
            _ => null,
        };
        if (pg is null)
        {
            return;   // not a database error: the global handler answers 500
        }

        int status;
        string message;
        switch (pg.SqlState)
        {
            case "45000":
                message = pg.MessageText;
                status = ConflictWords.Any(w => message.Contains(w, StringComparison.OrdinalIgnoreCase)) ? 409 : 400;
                break;
            case PostgresErrorCodes.UniqueViolation:
                (status, message) = (409, "This already exists.");
                break;
            case PostgresErrorCodes.CheckViolation:
            case PostgresErrorCodes.NotNullViolation:
            case PostgresErrorCodes.ForeignKeyViolation:
                (status, message) = (400, "Some of the values are not allowed. Please check the form.");
                break;
            case PostgresErrorCodes.InsufficientPrivilege:
                logger.LogError(pg, "Database refused an action (permission)");
                (status, message) = (403, "The database does not allow this action.");
                break;
            default:
                if (pg.SqlState.StartsWith("22"))
                {
                    (status, message) = (400, "Some of the values are not valid.");
                    break;
                }
                logger.LogError(pg, "Database error {SqlState}", pg.SqlState);
                (status, message) = (500, "Something went wrong on our side. Please try again.");
                break;
        }
        context.Result = ApiErrors.Result(status, message);
        context.ExceptionHandled = true;
    }
}
