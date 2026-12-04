def any_overdue(invoices):
    return any(i.days_late > 30 for i in invoices)
