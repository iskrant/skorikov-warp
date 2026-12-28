# Скрипт для наложения подписи художника на все изображения картин
# Требуется установленный ImageMagick

param(
    [string]$InputPath = "assets\images",
    [string]$OutputPath = "assets\images_signed", 
    [string]$SignaturePath = "themes\gallery\static\images\sig3.1.png",
    [switch]$Backup = $true
)

# Проверяем наличие ImageMagick
try {
    $magickVersion = magick -version 2>$null
    if (-not $magickVersion) {
        throw "ImageMagick not found"
    }
    Write-Host "ImageMagick найден" -ForegroundColor Green
} catch {
    Write-Host "ОШИБКА: ImageMagick не установлен!" -ForegroundColor Red
    Write-Host "Установите ImageMagick с https://imagemagick.org/script/download.php#windows" -ForegroundColor Yellow
    exit 1
}

# Создаем папку для результата
if (-not (Test-Path $OutputPath)) {
    New-Item -ItemType Directory -Path $OutputPath -Force
    Write-Host "Создана папка: $OutputPath" -ForegroundColor Green
}

# Создаем резервную копию если нужно
if ($Backup -and -not (Test-Path "assets\images_backup")) {
    Write-Host "Создаем резервную копию..." -ForegroundColor Yellow
    Copy-Item -Path $InputPath -Destination "assets\images_backup" -Recurse -Force
    Write-Host "Резервная копия создана в assets\images_backup" -ForegroundColor Green
}

# Получаем все изображения картин (исключаем служебные файлы)
$imageFiles = Get-ChildItem -Path $InputPath -Include @("*.jpg", "*.jpeg", "*.JPG", "*.JPEG") -Exclude @("avatar.*", "brush.*", "qr.*", "tel.*", "social.*") -File

Write-Host "Найдено $($imageFiles.Count) изображений для обработки" -ForegroundColor Cyan

$processed = 0
$errors = 0

foreach ($file in $imageFiles) {
    $inputFile = $file.FullName
    $outputFile = Join-Path $OutputPath $file.Name
    
    Write-Host "Обрабатываем: $($file.Name)" -ForegroundColor White
    
    try {
        # Получаем размеры изображения
        $imageInfo = magick identify -format "%w %h" $inputFile
        $dimensions = $imageInfo.Split(' ')
        $width = [int]$dimensions[0]
        $height = [int]$dimensions[1]
        
        # Вычисляем размер и позицию подписи (10% от ширины, в левом нижнем углу)
        $signatureWidth = [math]::Max(100, [int]($width * 0.15))  # минимум 100px, максимум 15% от ширины
        $signatureHeight = [int]($signatureWidth * 0.33)  # соотношение 3:1
        
        # Отступы от краев (3% от размеров изображения)
        $offsetX = [int]($width * 0.02)
        $offsetY = [int]($height * 0.02)
        
        # Позиция подписи (левый нижний угол)
        $positionX = $offsetX
        $positionY = $height - $signatureHeight - $offsetY
        
        # Накладываем подпись
        $command = "magick `"$inputFile`" `"$SignaturePath`" -resize ${signatureWidth}x${signatureHeight} -geometry +${positionX}+${positionY} -composite `"$outputFile`""
        
        # Выполняем команду
        Invoke-Expression $command
        
        if ($LASTEXITCODE -eq 0) {
            Write-Host "✓ Обработано: $($file.Name)" -ForegroundColor Green
            $processed++
        } else {
            throw "ImageMagick returned error code $LASTEXITCODE"
        }
        
    } catch {
        Write-Host "✗ Ошибка при обработке $($file.Name): $($_.Exception.Message)" -ForegroundColor Red
        $errors++
    }
}

Write-Host "`nОбработка завершена!" -ForegroundColor Cyan
Write-Host "Успешно обработано: $processed файлов" -ForegroundColor Green
if ($errors -gt 0) {
    Write-Host "Ошибок: $errors" -ForegroundColor Red
}

Write-Host "`nОбработанные изображения сохранены в: $OutputPath" -ForegroundColor Yellow

# Предлагаем заменить оригиналы
$replace = Read-Host "`nЗаменить оригинальные файлы обработанными? (y/N)"
if ($replace -eq 'y' -or $replace -eq 'Y') {
    Write-Host "Заменяем оригинальные файлы..." -ForegroundColor Yellow
    
    Get-ChildItem -Path $OutputPath -File | ForEach-Object {
        $originalPath = Join-Path $InputPath $_.Name
        Copy-Item -Path $_.FullName -Destination $originalPath -Force
        Write-Host "Заменен: $($_.Name)" -ForegroundColor Green
    }
    
    Write-Host "Готово! Все файлы заменены." -ForegroundColor Green
    Write-Host "Резервные копии находятся в: assets\images_backup" -ForegroundColor Cyan
}
