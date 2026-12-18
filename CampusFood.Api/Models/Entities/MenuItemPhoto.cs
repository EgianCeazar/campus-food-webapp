using System;
using System.Collections.Generic;

namespace CampusFood.Api.Models.Entities;

/// <summary>
/// Food photos uploaded by the stalls
/// </summary>
public partial class MenuItemPhoto
{
    public int ItemId { get; set; }

    public string MimeType { get; set; } = null!;

    public byte[] Image { get; set; } = null!;

    public DateTime UploadedAt { get; set; }

    public virtual MenuItem Item { get; set; } = null!;
}
