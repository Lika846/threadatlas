## Edge equivalence with production related lists

| Dataset | Conversations | Identical lists | Different | Max score difference |
| --- | --- | --- | --- | --- |
| labelled453 | 453 | 453 | 0 | 0.0e+0 |
| large2953 | 2953 | 2953 | 0 | 0.0e+0 |

## Semantic edges (union of directed top-5 lists at ≥ 0.35)

| Dataset | Edges | Reciprocal | Mean degree | Max degree | Nodes with > 5 | Isolated |
| --- | --- | --- | --- | --- | --- | --- |
| labelled453 | 868 | 499 (57%) | 3.832 | 20 | 115 | 64 |
| sub1000 | 4012 | 883 (22%) | 8.024 | 27 | 688 | 8 |
| large2953 | 12077 | 2487 (21%) | 8.179 | 26 | 2161 | 14 |
| aug10000 | 33460 | 16516 (49%) | 6.692 | 42 | 5708 | 0 |

## Time and memory (seed 1, first run; one process per layout)

| Dataset | Method | kNN s | PCA s | Layout s (incl. PCA) | Peak RSS after load MB | after kNN MB | end MB |
| --- | --- | --- | --- | --- | --- | --- | --- |
| labelled453 | pca | 0.09 | 0.16 | 0.17 | 44 | 58 | 63 |
| labelled453 | umap | 0.08 | – | 0.79 | 45 | 59 | 107 |
| labelled453 | umap-pca | 0.08 | 0.17 | 0.93 | 44 | 59 | 108 |
| labelled453 | umap-pca-md05 | 0.11 | 0.17 | 0.86 | 44 | 59 | 110 |
| labelled453 | fa2 | 0.09 | 0.17 | 0.70 | 45 | 59 | 77 |
| sub1000 | pca | 0.34 | 0.37 | 0.37 | 47 | 63 | 67 |
| sub1000 | umap | 0.38 | – | 1.69 | 48 | 63 | 175 |
| sub1000 | umap-pca | 0.31 | 0.31 | 2.17 | 48 | 62 | 168 |
| sub1000 | umap-pca-md05 | 0.30 | 0.32 | 2.10 | 48 | 62 | 168 |
| sub1000 | fa2 | 0.30 | 0.36 | 2.78 | 48 | 62 | 83 |
| large2953 | pca | 2.52 | 0.93 | 0.93 | 62 | 76 | 79 |
| large2953 | umap | 2.85 | – | 6.47 | 61 | 76 | 346 |
| large2953 | umap-pca | 4.95 | 3.93 | 11.7 | 61 | 76 | 349 |
| large2953 | umap-pca-md05 | 2.46 | 0.94 | 6.38 | 62 | 77 | 353 |
| large2953 | fa2 | 2.50 | 0.82 | 5.59 | 61 | 75 | 195 |
| aug10000 | pca | 27.9 | 2.69 | 2.69 | 108 | 122 | 129 |
| aug10000 | umap | 27.5 | – | 9.77 | 108 | 123 | 703 |
| aug10000 | umap-pca | 27.1 | 2.63 | 12.3 | 108 | 121 | 714 |
| aug10000 | umap-pca-md05 | 28.5 | 2.85 | 13.6 | 108 | 124 | 714 |
| aug10000 | fa2 | 27.1 | 2.70 | 20.8 | 108 | 122 | 506 |

## Neighbourhoods and false neighbours

| Dataset | Method | NP@5 | NP@15 | Edges drawn short (2-d top 15) | False 2-d neighbours (top 5) | 2-d top 5 below 0.35 (high-dim top 5) |
| --- | --- | --- | --- | --- | --- | --- |
| labelled453 | pca | 0.084 | 0.199 | 0.348 | 0.792 | 0.898 (0.396) |
| labelled453 | umap | 0.438 | 0.541 | 0.869 | 0.284 | 0.624 (0.396) |
| labelled453 | umap-pca | 0.445 | 0.538 | 0.866 | 0.285 | 0.609 (0.396) |
| labelled453 | umap-pca-md05 | 0.387 | 0.509 | 0.863 | 0.362 | 0.641 (0.396) |
| labelled453 | fa2 | 0.239 | 0.405 | 0.696 | 0.528 | 0.743 (0.396) |
| sub1000 | pca | 0.11 | 0.191 | 0.246 | 0.776 | 0.539 (0.021) |
| sub1000 | umap | 0.33 | 0.442 | 0.66 | 0.382 | 0.117 (0.021) |
| sub1000 | umap-pca | 0.327 | 0.439 | 0.666 | 0.386 | 0.121 (0.021) |
| sub1000 | umap-pca-md05 | 0.301 | 0.433 | 0.654 | 0.422 | 0.14 (0.021) |
| sub1000 | fa2 | 0.22 | 0.391 | 0.522 | 0.533 | 0.219 (0.021) |
| large2953 | pca | 0.064 | 0.107 | 0.139 | 0.876 | 0.539 (0.014) |
| large2953 | umap | 0.247 | 0.342 | 0.524 | 0.525 | 0.11 (0.014) |
| large2953 | umap-pca | 0.248 | 0.34 | 0.521 | 0.521 | 0.108 (0.014) |
| large2953 | umap-pca-md05 | 0.206 | 0.313 | 0.475 | 0.586 | 0.133 (0.014) |
| large2953 | fa2 | 0.135 | 0.235 | 0.32 | 0.706 | 0.245 (0.014) |
| aug10000 | pca | 0.103 | 0.109 | 0.202 | 0.862 | 0.448 (0) |
| aug10000 | umap | 0.412 | 0.405 | 0.655 | 0.412 | 0.025 (0) |
| aug10000 | umap-pca | 0.417 | 0.411 | 0.664 | 0.403 | 0.024 (0) |
| aug10000 | umap-pca-md05 | 0.331 | 0.358 | 0.584 | 0.518 | 0.044 (0) |
| aug10000 | fa2 | 0.204 | 0.253 | 0.387 | 0.67 | 0.15 (0) |

## Coherence of the 10 nearest (layout / high-dim / chance)

| Dataset | Method | Production theme | Labelled subject | Labelled topic (short only) |
| --- | --- | --- | --- | --- |
| labelled453 | pca | 0.435 / 0.71 / 0.099 | 0.349 / 0.619 / 0.083 | 0.088 / 0.325 / 0.018 |
| labelled453 | umap | 0.774 / 0.71 / 0.099 | 0.637 / 0.619 / 0.083 | 0.31 / 0.325 / 0.018 |
| labelled453 | umap-pca | 0.762 / 0.71 / 0.099 | 0.639 / 0.619 / 0.083 | 0.306 / 0.325 / 0.018 |
| labelled453 | umap-pca-md05 | 0.742 / 0.71 / 0.099 | 0.625 / 0.619 / 0.083 | 0.287 / 0.325 / 0.018 |
| labelled453 | fa2 | 0.598 / 0.71 / 0.099 | 0.523 / 0.619 / 0.083 | 0.202 / 0.325 / 0.018 |
| sub1000 | pca | 0.416 / 0.838 / 0.092 | 0.341 / 0.76 / 0.069 | 0.103 / 0.194 / 0.021 |
| sub1000 | umap | 0.782 / 0.838 / 0.092 | 0.67 / 0.76 / 0.069 | 0.367 / 0.194 / 0.021 |
| sub1000 | umap-pca | 0.783 / 0.838 / 0.092 | 0.675 / 0.76 / 0.069 | 0.386 / 0.194 / 0.021 |
| sub1000 | umap-pca-md05 | 0.781 / 0.838 / 0.092 | 0.672 / 0.76 / 0.069 | 0.302 / 0.194 / 0.021 |
| sub1000 | fa2 | 0.749 / 0.838 / 0.092 | 0.655 / 0.76 / 0.069 | 0.284 / 0.194 / 0.021 |
| large2953 | pca | 0.433 / 0.845 / 0.093 | 0.368 / 0.776 / 0.07 | 0.074 / 0.153 / 0.018 |
| large2953 | umap | 0.796 / 0.845 / 0.093 | 0.699 / 0.776 / 0.07 | 0.351 / 0.153 / 0.018 |
| large2953 | umap-pca | 0.796 / 0.845 / 0.093 | 0.701 / 0.776 / 0.07 | 0.339 / 0.153 / 0.018 |
| large2953 | umap-pca-md05 | 0.79 / 0.845 / 0.093 | 0.691 / 0.776 / 0.07 | 0.38 / 0.153 / 0.018 |
| large2953 | fa2 | 0.735 / 0.845 / 0.093 | 0.641 / 0.776 / 0.07 | 0.339 / 0.153 / 0.018 |
| aug10000 | pca | 0.504 / 0.892 / 0.093 | 0.435 / 0.842 / 0.069 | 0.212 / 0.835 / 0.018 |
| aug10000 | umap | 0.856 / 0.892 / 0.093 | 0.788 / 0.842 / 0.069 | 0.702 / 0.835 / 0.018 |
| aug10000 | umap-pca | 0.858 / 0.892 / 0.093 | 0.794 / 0.842 / 0.069 | 0.706 / 0.835 / 0.018 |
| aug10000 | umap-pca-md05 | 0.847 / 0.892 / 0.093 | 0.772 / 0.842 / 0.069 | 0.676 / 0.835 / 0.018 |
| aug10000 | fa2 | 0.765 / 0.892 / 0.093 | 0.689 / 0.842 / 0.069 | 0.57 / 0.835 / 0.018 |

## Cross-subject links, multi-subject and isolated conversations

| Dataset | Method | Cross-subject edges | drawn short: cross / within | Multi-subject: 2-d top 15 covers ≥ 2 subjects (high-dim) | Isolated: nearest-neighbour distance ÷ others' |
| --- | --- | --- | --- | --- | --- |
| labelled453 | pca | 99 | 0.222 / 0.364 | 0.622 (0.905; n = 74) | 1.047 |
| labelled453 | umap | 99 | 0.727 / 0.887 | 0.743 (0.905; n = 74) | 1.359 |
| labelled453 | umap-pca | 99 | 0.758 / 0.88 | 0.743 (0.905; n = 74) | 1.35 |
| labelled453 | umap-pca-md05 | 99 | 0.768 / 0.875 | 0.716 (0.905; n = 74) | 1.208 |
| labelled453 | fa2 | 99 | 0.475 / 0.724 | 0.662 (0.905; n = 74) | 1.14 |
| sub1000 | pca | 45 | 0.111 / 0.248 | 0.761 (0.777; n = 570) | 0.78 |
| sub1000 | umap | 45 | 0.756 / 0.659 | 0.704 (0.777; n = 570) | 2.352 |
| sub1000 | umap-pca | 45 | 0.756 / 0.665 | 0.709 (0.777; n = 570) | 4.16 |
| sub1000 | umap-pca-md05 | 45 | 0.822 / 0.652 | 0.718 (0.777; n = 570) | 2.237 |
| sub1000 | fa2 | 45 | 0.622 / 0.521 | 0.721 (0.777; n = 570) | 1.629 |
| large2953 | pca | 120 | 0.033 / 0.14 | 0.804 (0.796; n = 1710) | 1.138 |
| large2953 | umap | 120 | 0.508 / 0.524 | 0.765 (0.796; n = 1710) | 2.037 |
| large2953 | umap-pca | 120 | 0.525 / 0.521 | 0.76 (0.796; n = 1710) | 2.455 |
| large2953 | umap-pca-md05 | 120 | 0.433 / 0.476 | 0.753 (0.796; n = 1710) | 2.552 |
| large2953 | fa2 | 120 | 0.283 / 0.32 | 0.749 (0.796; n = 1710) | 1.25 |
| aug10000 | pca | 278 | 0.018 / 0.204 | 0.856 (0.995; n = 5723) |  |
| aug10000 | umap | 278 | 0.338 / 0.658 | 0.953 (0.995; n = 5723) |  |
| aug10000 | umap-pca | 278 | 0.309 / 0.667 | 0.956 (0.995; n = 5723) |  |
| aug10000 | umap-pca-md05 | 278 | 0.288 / 0.587 | 0.938 (0.995; n = 5723) |  |
| aug10000 | fa2 | 278 | 0.176 / 0.389 | 0.876 (0.995; n = 5723) |  |

## Reproducibility and displacement (relative to the layout's RMS radius, after Procrustes)

| Comparison | Dataset | Shared | Identical | Median | p90 | Max |
| --- | --- | --- | --- | --- | --- | --- |
| pca same seed | labelled453 | 453 | yes | 0 | 0 | 0 |
| umap same seed | labelled453 | 453 | yes | 0 | 0 | 0 |
| umap-pca same seed | labelled453 | 453 | yes | 0 | 0 | 0 |
| fa2 same seed | labelled453 | 453 | yes | 0 | 0 | 0 |
| umap seed 2 vs 1 | labelled453 | 453 | no | 0.301 | 0.635 | 1.198 |
| umap seed 3 vs 1 | labelled453 | 453 | no | 0.438 | 1.024 | 1.86 |
| umap-pca seed 2 vs 1 | labelled453 | 453 | no | 0.1 | 0.194 | 1.927 |
| umap-pca seed 3 vs 1 | labelled453 | 453 | no | 0.184 | 0.55 | 1.007 |
| pca same seed | large2953 | 2953 | yes | 0 | 0 | 0 |
| umap same seed | large2953 | 2953 | yes | 0 | 0 | 0 |
| umap-pca same seed | large2953 | 2953 | yes | 0 | 0 | 0 |
| fa2 same seed | large2953 | 2953 | yes | 0 | 0 | 0 |
| umap seed 2 vs 1 | large2953 | 2953 | no | 0.884 | 1.36 | 1.743 |
| umap seed 3 vs 1 | large2953 | 2953 | no | 0.831 | 1.177 | 2.025 |
| umap-pca seed 2 vs 1 | large2953 | 2953 | no | 0.163 | 0.299 | 2.184 |
| umap-pca seed 3 vs 1 | large2953 | 2953 | no | 0.2 | 0.68 | 2.802 |
| pca cold, +10% | labelled453 | 408 | no | 0.04 | 0.074 | 0.132 |
| umap cold, +10% | labelled453 | 408 | no | 0.255 | 0.594 | 2.33 |
| umap-pca cold, +10% | labelled453 | 408 | no | 0.639 | 0.978 | 1.913 |
| fa2 cold, +10% | labelled453 | 408 | no | 0.054 | 0.121 | 0.238 |
| umap-pca warm (full), +10% | labelled453 | 408 | no | 0.33 | 0.521 | 2.354 |
| umap-pca warm (short), +10% | labelled453 | 408 | no | 0.17 | 0.336 | 2.411 |
| fa2 warm (full), +10% | labelled453 | 408 | no | 0.053 | 0.119 | 0.239 |
| fa2 warm (short), +10% | labelled453 | 408 | no | 0.05 | 0.109 | 0.238 |
| pca cold, +1% | labelled453 | 448 | no | 0.009 | 0.017 | 0.027 |
| umap cold, +1% | labelled453 | 448 | no | 0.779 | 1.073 | 1.564 |
| umap-pca cold, +1% | labelled453 | 448 | no | 0.2 | 0.595 | 1.885 |
| fa2 cold, +1% | labelled453 | 448 | no | 0.022 | 0.066 | 0.162 |
| umap-pca warm (full), +1% | labelled453 | 448 | no | 0.057 | 0.127 | 0.901 |
| umap-pca warm (short), +1% | labelled453 | 448 | no | 0.152 | 0.326 | 0.811 |
| fa2 warm (full), +1% | labelled453 | 448 | no | 0.015 | 0.043 | 0.162 |
| fa2 warm (short), +1% | labelled453 | 448 | no | 0.015 | 0.041 | 0.16 |
| pca cold, +10% | large2953 | 2658 | no | 0.03 | 0.051 | 0.084 |
| umap cold, +10% | large2953 | 2658 | no | 0.774 | 1.403 | 1.986 |
| umap-pca cold, +10% | large2953 | 2658 | no | 0.221 | 0.513 | 2.336 |
| fa2 cold, +10% | large2953 | 2658 | no | 0.126 | 0.497 | 0.796 |
| umap-pca warm (full), +10% | large2953 | 2658 | no | 0.188 | 0.333 | 1.857 |
| umap-pca warm (short), +10% | large2953 | 2658 | no | 0.141 | 0.258 | 1.276 |
| fa2 warm (full), +10% | large2953 | 2658 | no | 0.05 | 0.099 | 0.295 |
| fa2 warm (short), +10% | large2953 | 2658 | no | 0.037 | 0.081 | 0.3 |
| pca cold, +1% | large2953 | 2923 | no | 0.008 | 0.026 | 0.042 |
| umap cold, +1% | large2953 | 2923 | no | 0.861 | 1.33 | 1.985 |
| umap-pca cold, +1% | large2953 | 2923 | no | 0.219 | 0.635 | 2.118 |
| fa2 cold, +1% | large2953 | 2923 | no | 0.066 | 0.122 | 0.289 |
| umap-pca warm (full), +1% | large2953 | 2923 | no | 0.171 | 0.364 | 2.009 |
| umap-pca warm (short), +1% | large2953 | 2923 | no | 0.134 | 0.267 | 1.906 |
| fa2 warm (full), +1% | large2953 | 2923 | no | 0.074 | 0.139 | 0.282 |
| fa2 warm (short), +1% | large2953 | 2923 | no | 0.029 | 0.06 | 0.206 |
| umap-pca-md05 same seed | labelled453 | 453 | yes | 0 | 0 | 0 |
| umap-pca-md05 warm (short), +1% | labelled453 | 448 | no | 0.159 | 0.353 | 1.089 |
| umap-pca-md05 same seed | large2953 | 2953 | yes | 0 | 0 | 0 |
| umap-pca-md05 warm (short), +1% | large2953 | 2923 | no | 0.076 | 0.198 | 1.967 |

## Warm-started layouts: quality and cost

| Layout | Dataset | NP@15 | Edges drawn short | Production theme coherence |
| --- | --- | --- | --- | --- |
| umap-pca warm full base90 | labelled453 | 0.537 | 0.87 | 0.769 |
| umap-pca warm short base90 | labelled453 | 0.505 | 0.836 | 0.752 |
| fa2 warm full base90 | labelled453 | 0.406 | 0.697 | 0.599 |
| fa2 warm short base90 | labelled453 | 0.407 | 0.698 | 0.598 |
| umap-pca warm full base99 | labelled453 | 0.542 | 0.88 | 0.777 |
| umap-pca warm short base99 | labelled453 | 0.516 | 0.848 | 0.754 |
| fa2 warm full base99 | labelled453 | 0.406 | 0.692 | 0.598 |
| fa2 warm short base99 | labelled453 | 0.406 | 0.696 | 0.598 |
| umap-pca warm full base90 | large2953 | 0.34 | 0.518 | 0.797 |
| umap-pca warm short base90 | large2953 | 0.294 | 0.454 | 0.789 |
| fa2 warm full base90 | large2953 | 0.232 | 0.314 | 0.736 |
| fa2 warm short base90 | large2953 | 0.233 | 0.316 | 0.735 |
| umap-pca warm full base99 | large2953 | 0.338 | 0.519 | 0.797 |
| umap-pca warm short base99 | large2953 | 0.301 | 0.462 | 0.788 |
| fa2 warm full base99 | large2953 | 0.235 | 0.317 | 0.737 |
| fa2 warm short base99 | large2953 | 0.234 | 0.318 | 0.734 |

| Dataset | Method | Started from | New rows (placed at their neighbours' mean) | Epochs / iterations | Layout s |
| --- | --- | --- | --- | --- | --- |
| labelled453 | umap-pca | labelled453-base90 | 45 | 500 | 0.65 |
| labelled453 | umap-pca | labelled453-base90 | 45 | 100 | 0.24 |
| labelled453 | fa2 | labelled453-base90 | 45 | 300 | 0.47 |
| labelled453 | fa2 | labelled453-base90 | 45 | 100 | 0.17 |
| labelled453 | umap-pca | labelled453-base99 | 5 | 500 | 0.65 |
| labelled453 | umap-pca | labelled453-base99 | 5 | 100 | 0.24 |
| labelled453 | fa2 | labelled453-base99 | 5 | 300 | 0.48 |
| labelled453 | fa2 | labelled453-base99 | 5 | 100 | 0.18 |
| large2953 | umap-pca | large2953-base90 | 295 | 400 | 5.06 |
| large2953 | umap-pca | large2953-base90 | 295 | 100 | 2.01 |
| large2953 | fa2 | large2953-base90 | 295 | 300 | 4.38 |
| large2953 | fa2 | large2953-base90 | 295 | 100 | 1.59 |
| large2953 | umap-pca | large2953-base99 | 30 | 400 | 5.19 |
| large2953 | umap-pca | large2953-base99 | 30 | 100 | 1.83 |
| large2953 | fa2 | large2953-base99 | 30 | 300 | 4.42 |
| large2953 | fa2 | large2953-base99 | 30 | 100 | 1.72 |
| labelled453 | umap-pca-md05 | labelled453-base99 | 5 | 100 | 0.27 |
| large2953 | umap-pca-md05 | large2953-base99 | 30 | 100 | 2.25 |
