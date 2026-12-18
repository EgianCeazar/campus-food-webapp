using System;
using System.Collections.Generic;

namespace CampusFood.Api.Models.Entities;

/// <summary>
/// GCash QR codes uploaded by the stalls
/// </summary>
public partial class VendorGcashQr
{
    public int VendorId { get; set; }

    public string MimeType { get; set; } = null!;

    public byte[] Image { get; set; } = null!;

    public DateTime UploadedAt { get; set; }

    public virtual Vendor Vendor { get; set; } = null!;
}
