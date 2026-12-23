<?php
namespace App;

#[\Testo\Test]
function medianOf(): void {}

#[\Testo\Filter\Group('fn')]
#[\Testo\Test]
function groupedFunction(): void {}

function helperFunction(): void {}
