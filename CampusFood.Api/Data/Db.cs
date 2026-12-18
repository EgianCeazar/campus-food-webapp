using System.Data;
using System.Data.Common;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace CampusFood.Api.Data;

/// <summary>Database helpers used by the controllers.</summary>
public static class Db
{
    /// <summary>
    /// Runs EF Core changes in one transaction and records who made them:
    /// fn_set_app_user() tells the database's audit triggers which user is acting
    /// (it lasts only for this transaction). With EnableRetryOnFailure, our own
    /// transactions must run through the execution strategy.
    /// </summary>
    public static Task InTransactionAsync(this CampusFoodContext db, int userId, Func<Task> work)
    {
        var strategy = db.Database.CreateExecutionStrategy();
        return strategy.ExecuteAsync(async () =>
        {
            await using var tx = await db.Database.BeginTransactionAsync();
            await db.Database.ExecuteSqlInterpolatedAsync($"SELECT fn_set_app_user({userId})");
            await work();
            await tx.CommitAsync();
        });
    }

    /// <summary>
    /// CALLs a stored procedure through EF Core's connection and returns its
    /// OUT parameters (PostgreSQL returns them as one row). Pass the IN values;
    /// outCount NULLs are added for the OUT parameters. Values are sent as
    /// parameters ($1, $2...), never pasted into the SQL text.
    /// </summary>
    public static async Task<object?[]> CallAsync(this CampusFoodContext db, string procedure, object?[] inValues, int outCount = 0)
    {
        if (!System.Text.RegularExpressions.Regex.IsMatch(procedure, "^sp_[a-z_]+$"))
        {
            throw new ArgumentException("Bad procedure name", nameof(procedure));
        }
        var args = Enumerable.Range(1, inValues.Length).Select(i => "$" + i)
            .Concat(Enumerable.Repeat("NULL", outCount));
        var conn = (NpgsqlConnection)db.Database.GetDbConnection();
        var opened = conn.State != ConnectionState.Open;
        if (opened)
        {
            await conn.OpenAsync();
        }
        try
        {
            await using var cmd = new NpgsqlCommand($"CALL {procedure}({string.Join(", ", args)})", conn);
            foreach (var v in inValues)
            {
                cmd.Parameters.Add(new NpgsqlParameter { Value = v ?? DBNull.Value });
            }
            await using var reader = await cmd.ExecuteReaderAsync();
            var result = new object?[outCount];
            if (outCount > 0 && await reader.ReadAsync())
            {
                for (var i = 0; i < outCount; i++)
                {
                    result[i] = reader.IsDBNull(i) ? null : reader.GetValue(i);
                }
            }
            return result;
        }
        finally
        {
            if (opened)
            {
                await conn.CloseAsync();
            }
        }
    }

    /// <summary>The database clock (Manila time): same-day rules use it, not the server's clock.</summary>
    public static async Task<DateTime> NowAsync(this CampusFoodContext db) =>
        await db.Database.SqlQuery<DateTime>($"SELECT fn_now() AS \"Value\"").SingleAsync();
}
