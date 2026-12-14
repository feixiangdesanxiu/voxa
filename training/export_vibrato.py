#!/usr/bin/env python3
"""Export the quality backbone of Vibrato v2.2 for local, dependency-free inference.

Source model: https://huggingface.co/Vibrato-ai/vibrato-v2 (Apache-2.0)
Checkpoint: vibrato-v2_2.pt (epoch 47, balanced selection)

The upstream model is a small multi-task CNN. This project only uses its shared
encoder and the five-dimensional *quality* head. The voice-type, technique and
vowel heads are intentionally omitted:

  * voice-type / fach is not learnable from the VocalSet corpus,
  * falsetto / nasal / mixed technique logits are untrained,
  * technique accuracy on held-out singers is only marginally above the majority
    baseline (though macro-F1 is meaningful),
  * the voice/vowel/technique heads are not needed for this app.

BatchNorm layers are folded into the preceding convolution so the browser only
needs plain Conv1d + ReLU + global-average-pooling + two Linear layers.

This script does not require PyTorch. It reads the upstream zip checkpoints with
a tiny restricted unpickler and writes:

  models/vibrato-v2_2-quality.bin   float32 little-endian weights
  models/vibrato-v2_2-quality.json  layer layout, metadata, validation metrics
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import pathlib
import pickle
import zipfile

import numpy as np

QUALITY_DIMS = ["brightness", "breathiness", "strain", "power", "stability"]
CONV_LAYERS = [
    ("conv1", 7, 2, 3, 0),
    ("conv2", 5, 2, 2, 1),
    ("conv3", 3, 2, 1, 2),
    ("conv4", 3, 2, 1, 3),
]

MODEL_CARD_TEST_METRICS = {
    "source": "Vibrato v2.2 model card (held-out singers)",
    "technique_accuracy": 0.696,
    "technique_macro_f1": 0.463,
    "vowel_accuracy": 0.747,
    "quality_r2": {
        "brightness": 0.787,
        "breathiness": 0.643,
        "strain": 0.377,
        "power": 0.973,
        "stability": 0.050,
    },
    "notes": [
        "stability is not reliable (R2 0.05); this app uses direct f0 dispersion instead",
        "vibrato / nasal / mixed / schwa logits are untrained and are not shipped",
        "voice type / fach head is omitted",
        "trained on 20 professional singers (VocalSet, 8.8 h, CC BY 4.0)",
    ],
}


class _Storage:
    def __init__(self, array: np.ndarray):
        self.array = array


class _Tensor:
    def __init__(self, array: np.ndarray):
        self.array = np.ascontiguousarray(array)

    @property
    def shape(self):
        return self.array.shape


class _CheckpointUnpickler(pickle.Unpickler):
    """Restricted unpickler for the tensor records used by torch.save."""

    def __init__(self, fileobj, zip_file: zipfile.ZipFile, prefix: str):
        super().__init__(fileobj)
        self.zip_file = zip_file
        self.prefix = prefix

    def find_class(self, module, name):
        if module == "torch" and name.endswith("Storage"):
            return {
                "FloatStorage": np.float32,
                "DoubleStorage": np.float64,
                "HalfStorage": np.float16,
                "LongStorage": np.int64,
                "IntStorage": np.int32,
            }[name]
        if module == "torch._utils" and name == "_rebuild_tensor_v2":
            return self._rebuild_tensor
        return super().find_class(module, name)

    def persistent_load(self, pid):
        _, storage_type, key, _location, _numel = pid
        dtype = np.dtype(storage_type)
        raw = self.zip_file.read(f"{self.prefix}data/{key}")
        return _Storage(np.frombuffer(raw, dtype=dtype))

    def _rebuild_tensor(self, storage, offset, size, stride, requires_grad, hooks=None):
        arr = storage.array
        if size == ():
            return _Tensor(np.array(arr[offset], dtype=arr.dtype))
        byte_strides = tuple(int(s) * arr.itemsize for s in stride)
        view = np.lib.stride_tricks.as_strided(
            arr[offset:], shape=tuple(size), strides=byte_strides
        )
        return _Tensor(np.array(view, dtype=arr.dtype))


def load_checkpoint(path: pathlib.Path) -> dict:
    with zipfile.ZipFile(path) as z:
        pkl_names = [name for name in z.namelist() if name.endswith("data.pkl")]
        if len(pkl_names) != 1:
            raise ValueError(f"expected exactly one data.pkl, found {pkl_names}")
        pkl_name = pkl_names[0]
        prefix = pkl_name[: -len("data.pkl")]
        unpickler = _CheckpointUnpickler(io.BytesIO(z.read(pkl_name)), z, prefix)
        return unpickler.load()


def fold_batch_norm(conv_weight, conv_bias, gamma, beta, running_mean, running_var, eps=1e-5):
    scale = gamma / np.sqrt(running_var + eps)
    weight = conv_weight * scale[:, None, None]
    bias = (conv_bias - running_mean) * scale + beta
    return weight.astype(np.float32), bias.astype(np.float32)


def sha256(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--checkpoint",
        default=str(pathlib.Path(__file__).resolve().parents[1] / "third_party" / "vibrato-v2" / "vibrato-v2_2.pt"),
    )
    parser.add_argument(
        "--out-dir",
        default=str(pathlib.Path(__file__).resolve().parents[1] / "models"),
    )
    args = parser.parse_args()

    checkpoint_path = pathlib.Path(args.checkpoint).resolve()
    out_dir = pathlib.Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    blob = load_checkpoint(checkpoint_path)
    state = blob["model_state_dict"]
    get = lambda key: state[key].array.astype(np.float32)

    buffers: list[np.ndarray] = []
    layers: list[dict] = []
    cursor = 0

    def append(param: np.ndarray, name: str, layer_name: str, kind: str):
        nonlocal cursor
        flat = np.ascontiguousarray(param, dtype="<f4").reshape(-1)
        start = cursor
        buffers.append(flat)
        cursor += flat.size
        return {
            "name": name,
            "layer": layer_name,
            "kind": kind,
            "offset": start,
            "length": int(flat.size),
        }

    for conv_name, kernel, stride, padding, block_index in CONV_LAYERS:
        prefix = f"encoder.encoder.{block_index}"
        w, b = fold_batch_norm(
            get(prefix + ".conv.weight"),
            get(prefix + ".conv.bias"),
            get(prefix + ".bn.weight"),
            get(prefix + ".bn.bias"),
            get(prefix + ".bn.running_mean"),
            get(prefix + ".bn.running_var"),
        )
        layer = {
            "name": conv_name,
            "type": "conv1d",
            "kernel": kernel,
            "stride": stride,
            "padding": padding,
            "inChannels": int(w.shape[1]),
            "outChannels": int(w.shape[0]),
            "relu": True,
        }
        layer["weights"] = append(w, conv_name + ".weight", conv_name, "conv1d")
        layer["bias"] = append(b, conv_name + ".bias", conv_name, "bias")
        layers.append(layer)

    # Quality head: Linear(256 -> 128), ReLU, Linear(128 -> 5), Sigmoid.
    fc1_w = get("quality_head.head.0.weight")
    fc1_b = get("quality_head.head.0.bias")
    fc2_w = get("quality_head.head.3.weight")
    fc2_b = get("quality_head.head.3.bias")

    fc1 = {
        "name": "quality_fc1",
        "type": "linear",
        "inFeatures": int(fc1_w.shape[1]),
        "outFeatures": int(fc1_w.shape[0]),
        "relu": True,
    }
    fc1["weights"] = append(fc1_w, "quality_fc1.weight", "quality_fc1", "linear")
    fc1["bias"] = append(fc1_b, "quality_fc1.bias", "quality_fc1", "bias")
    layers.append(fc1)

    fc2 = {
        "name": "quality_out",
        "type": "linear",
        "inFeatures": int(fc2_w.shape[1]),
        "outFeatures": int(fc2_w.shape[0]),
        "sigmoid": True,
    }
    fc2["weights"] = append(fc2_w, "quality_out.weight", "quality_out", "linear")
    fc2["bias"] = append(fc2_b, "quality_out.bias", "quality_out", "bias")
    layers.append(fc2)

    all_weights = np.concatenate(buffers)
    bin_path = out_dir / "vibrato-v2_2-quality.bin"
    with open(bin_path, "wb") as f:
        f.write(all_weights.astype("<f4").tobytes())

    manifest = {
        "name": "Vibrato v2.2 quality backbone",
        "source": "Vibrato-ai/vibrato-v2",
        "sourceUrl": "https://huggingface.co/Vibrato-ai/vibrato-v2",
        "license": "Apache-2.0",
        "version": "2.2",
        "checkpointEpoch": int(blob.get("epoch", -1)),
        "sampleRate": 16000,
        "windowSamples": 4000,
        "windowSeconds": 0.25,
        "qualityDims": QUALITY_DIMS,
        "outputs": [
            {"name": name, "index": i} for i, name in enumerate(QUALITY_DIMS)
        ],
        "inputLayout": "channel-first [1, 4000]; raw normalized amplitude, no feature scaling",
        "normalizer": {
            k: [float(x) for x in v]
            for k, v in blob.get("normalizer", {}).items()
        },
        "layers": layers,
        "paramCount": int(all_weights.size),
        "binFile": "vibrato-v2_2-quality.bin",
        "binSha256": sha256(bin_path),
        "sourceCheckpointSha256": sha256(checkpoint_path),
        "validation": MODEL_CARD_TEST_METRICS,
        "trainingHeadReportedValidation": blob.get("balanced", {}),
        "runtime": {
            "note": "BatchNorm folded into convolution (eps=1e-5); dropout is inference identity",
            "pooling": "global average over time",
            "head": "Linear 256->128 -> ReLU -> Linear 128->5 -> Sigmoid",
            "omittedHeads": ["voice", "technique", "vowel"],
        },
    }
    json_path = out_dir / "vibrato-v2_2-quality.json"
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
        f.write("\n")

    print(f"wrote {bin_path} ({bin_path.stat().st_size:,} bytes, {all_weights.size:,} float32 params)")
    print(f"wrote {json_path}")
    if all_weights.size > 300_000:
        raise RuntimeError("exported parameter count is unexpectedly large")


if __name__ == "__main__":
    main()
