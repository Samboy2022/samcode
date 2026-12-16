<?php
namespace App\Services;
class InvoiceService {
  public function calculateTotal(float $amount, float $rate): float {
    return round($amount * (1 - $rate), 2);
  }
}
