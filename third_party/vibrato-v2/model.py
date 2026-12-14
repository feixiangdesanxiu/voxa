"""
ToneyMultiTask Model Architecture

Multi-task CNN for vocal analysis. Matches the ToneyMultiTaskV1 CoreML model spec:
- Input: [batch, 4000] raw audio (0.25s @ 16kHz)
- Output heads:
  - voice_logits [6]: soprano, mezzo-soprano, alto, tenor, baritone, bass
  - technique_logits [7]: belt, falsetto, vibrato, straight, breathy, nasal, mixed
  - vowel_logits [6]: a, e, i, o, u, schwa
  - quality_scores [5]: brightness, breathiness, strain, power, stability
"""

import torch
import torch.nn as nn
import torch.nn.functional as F


# Label mappings (must match CoreML model)
VOICE_TYPES = ["soprano", "mezzo-soprano", "alto", "tenor", "baritone", "bass"]
TECHNIQUES = ["belt", "falsetto", "vibrato", "straight", "breathy", "nasal", "mixed"]
VOWELS = ["a", "e", "i", "o", "u", "schwa"]
QUALITY_DIMS = ["brightness", "breathiness", "strain", "power", "stability"]


class ConvBlock(nn.Module):
    """1D convolution block with batch norm and ReLU."""

    def __init__(self, in_channels: int, out_channels: int, kernel_size: int = 3, stride: int = 1):
        super().__init__()
        self.conv = nn.Conv1d(in_channels, out_channels, kernel_size, stride=stride, padding=kernel_size // 2)
        self.bn = nn.BatchNorm1d(out_channels)
        self.relu = nn.ReLU(inplace=True)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.relu(self.bn(self.conv(x)))


class SharedEncoder(nn.Module):
    """Shared convolutional encoder for all task heads."""

    def __init__(self, input_length: int = 4000):
        super().__init__()
        self.encoder = nn.Sequential(
            # Block 1: 1 -> 32 channels, downsample 2x
            ConvBlock(1, 32, kernel_size=7, stride=2),
            # Block 2: 32 -> 64 channels, downsample 2x
            ConvBlock(32, 64, kernel_size=5, stride=2),
            # Block 3: 64 -> 128 channels, downsample 2x
            ConvBlock(64, 128, kernel_size=3, stride=2),
            # Block 4: 128 -> 256 channels, downsample 2x
            ConvBlock(128, 256, kernel_size=3, stride=2),
            # Global average pooling
            nn.AdaptiveAvgPool1d(1),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        # x: [batch, 4000] -> [batch, 1, 4000]
        if x.dim() == 2:
            x = x.unsqueeze(1)
        features = self.encoder(x)  # [batch, 256, 1]
        return features.squeeze(-1)  # [batch, 256]


class ClassificationHead(nn.Module):
    """Task-specific classification head."""

    def __init__(self, in_features: int, num_classes: int, dropout: float = 0.3):
        super().__init__()
        self.head = nn.Sequential(
            nn.Linear(in_features, 128),
            nn.ReLU(inplace=True),
            nn.Dropout(dropout),
            nn.Linear(128, num_classes),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.head(x)


class RegressionHead(nn.Module):
    """Task-specific regression head for quality scores."""

    def __init__(self, in_features: int, num_outputs: int, dropout: float = 0.3):
        super().__init__()
        self.head = nn.Sequential(
            nn.Linear(in_features, 128),
            nn.ReLU(inplace=True),
            nn.Dropout(dropout),
            nn.Linear(128, num_outputs),
            nn.Sigmoid(),  # Output in [0, 1]
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.head(x)


class ToneyMultiTask(nn.Module):
    """
    Multi-task vocal analysis model.

    Takes raw audio input and produces four outputs:
    1. Voice type classification (6 classes)
    2. Singing technique classification (7 classes)
    3. Vowel classification (6 classes)
    4. Vocal quality regression (5 continuous values)
    """

    def __init__(self, input_length: int = 4000):
        super().__init__()
        self.encoder = SharedEncoder(input_length)
        encoder_dim = 256

        self.voice_head = ClassificationHead(encoder_dim, len(VOICE_TYPES))
        self.technique_head = ClassificationHead(encoder_dim, len(TECHNIQUES))
        self.vowel_head = ClassificationHead(encoder_dim, len(VOWELS))
        self.quality_head = RegressionHead(encoder_dim, len(QUALITY_DIMS))

    def forward(self, audio_input: torch.Tensor):
        """
        Args:
            audio_input: [batch, 4000] raw audio samples

        Returns:
            dict with keys: voice_logits, technique_logits, vowel_logits, quality_scores
        """
        features = self.encoder(audio_input)

        return {
            "voice_logits": self.voice_head(features),
            "technique_logits": self.technique_head(features),
            "vowel_logits": self.vowel_head(features),
            "quality_scores": self.quality_head(features),
        }


def get_model(input_length: int = 4000) -> ToneyMultiTask:
    """Create a new ToneyMultiTask model instance."""
    return ToneyMultiTask(input_length=input_length)


def count_parameters(model: nn.Module) -> int:
    """Count trainable parameters."""
    return sum(p.numel() for p in model.parameters() if p.requires_grad)


if __name__ == "__main__":
    model = get_model()
    print(f"ToneyMultiTask model")
    print(f"  Parameters: {count_parameters(model):,}")
    print(f"  Input: [batch, 4000] (0.25s @ 16kHz)")
    print(f"  Outputs:")
    print(f"    voice_logits: [{len(VOICE_TYPES)}] {VOICE_TYPES}")
    print(f"    technique_logits: [{len(TECHNIQUES)}] {TECHNIQUES}")
    print(f"    vowel_logits: [{len(VOWELS)}] {VOWELS}")
    print(f"    quality_scores: [{len(QUALITY_DIMS)}] {QUALITY_DIMS}")

    # Test forward pass
    x = torch.randn(2, 4000)
    out = model(x)
    for key, val in out.items():
        print(f"  {key}: {val.shape}")
