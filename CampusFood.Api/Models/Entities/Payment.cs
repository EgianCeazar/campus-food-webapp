using System;
using System.Collections.Generic;

namespace CampusFood.Api.Models.Entities;

/// <summary>
/// One payment record per order
/// </summary>
public partial class Payment
{
    public int PaymentId { get; set; }

    public int OrderId { get; set; }

    public string Method { get; set; } = null!;

    public decimal Amount { get; set; }

    public string PaymentStatus { get; set; } = null!;

    public string? GcashRefNo { get; set; }

    public string? PayerMobile { get; set; }

    public decimal? AmountTendered { get; set; }

    public decimal? ChangeGiven { get; set; }

    public int? VerifiedBy { get; set; }

    public DateTime? PaidAt { get; set; }

    public DateTime? RefundedAt { get; set; }

    public virtual Order Order { get; set; } = null!;

    public virtual User? VerifiedByNavigation { get; set; }
}
