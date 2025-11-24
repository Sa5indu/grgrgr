let timelineChart = null;

async function searchArtist() {
    const query = document.getElementById('searchInput').value;
    if (!query) return;

    try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
        const artists = await response.json();
        displaySearchResults(artists);
    } catch (error) {
        console.error('Error searching:', error);
    }
}

function displaySearchResults(artists) {
    const container = document.getElementById('searchResults');
    container.innerHTML = '';

    if (artists.length === 0) {
        container.innerHTML = '<div class="search-item">No artists found</div>';
        return;
    }

    artists.forEach(artist => {
        const div = document.createElement('div');
        div.className = 'search-item';
        const imgUrl = artist.images[0] ? artist.images[0].url : 'https://via.placeholder.com/40';
        div.innerHTML = `
            <img src="${imgUrl}" alt="${artist.name}">
            <span>${artist.name}</span>
        `;
        div.onclick = () => loadArtistDashboard(artist.id);
        container.appendChild(div);
    });
}

async function loadArtistDashboard(artistId) {
    document.getElementById('searchResults').innerHTML = ''; // Clear search
    document.getElementById('searchInput').value = '';

    try {
        const response = await fetch(`/api/artist/${artistId}/timeline`);
        const data = await response.json();

        renderDashboard(data);
    } catch (error) {
        console.error('Error loading dashboard:', error);
    }
}

function renderDashboard(data) {
    document.getElementById('dashboard').style.display = 'block';

    // Header Info
    const artist = data.artist;
    document.getElementById('artistName').textContent = artist.name;
    document.getElementById('artistGenres').textContent = artist.genres.join(', ');
    document.getElementById('artistPopularity').textContent = artist.popularity;
    document.getElementById('artistFollowers').textContent = artist.followers.total.toLocaleString();

    if (artist.images.length > 0) {
        document.getElementById('artistImage').src = artist.images[0].url;
    }

    // Top Tracks
    const tracksList = document.getElementById('topTracksList');
    tracksList.innerHTML = '';
    data.top_tracks.slice(0, 5).forEach(track => {
        const li = document.createElement('li');
        li.innerHTML = `
            <img src="${track.album.images[2]?.url}" style="width: 40px; margin-right: 10px;">
            <div>
                <div style="font-weight: bold;">${track.name}</div>
                <div style="font-size: 0.8rem; color: #b3b3b3;">${track.album.name} (${track.album.release_date.substring(0,4)})</div>
            </div>
            <div style="margin-left: auto;">${track.popularity} pop</div>
        `;
        tracksList.appendChild(li);
    });

    // Related Artists
    const relatedGrid = document.getElementById('relatedArtists');
    relatedGrid.innerHTML = '';
    data.related_artists.slice(0, 8).forEach(rel => {
        const div = document.createElement('div');
        div.className = 'related-artist';
        div.onclick = () => loadArtistDashboard(rel.id);
        div.innerHTML = `
            <img src="${rel.images[0]?.url || 'https://via.placeholder.com/100'}" alt="${rel.name}">
            <span>${rel.name}</span>
        `;
        relatedGrid.appendChild(div);
    });

    // Collaborations
    const collabGrid = document.getElementById('collaborations');
    collabGrid.innerHTML = '';
    if (data.collaborations && data.collaborations.length > 0) {
        data.collaborations.forEach(collab => {
            const div = document.createElement('div');
            div.className = 'related-artist';
            // We don't have images for these unless we fetch them, so we use placeholder or try to find one if possible?
            // For now, simple placeholder or if we had it. The ID can be used to navigate.
            div.onclick = () => loadArtistDashboard(collab.id);
            div.innerHTML = `
                <img src="https://via.placeholder.com/100?text=${encodeURIComponent(collab.name.charAt(0))}" alt="${collab.name}">
                <span>${collab.name}</span>
                <div style="font-size:0.7em;color:#888">${collab.count} projects</div>
            `;
            collabGrid.appendChild(div);
        });
    } else {
        collabGrid.innerHTML = '<p style="color:#888">No direct collaborations found in recent albums/top tracks.</p>';
    }

    // Timeline Chart
    renderChart(data.albums);
}

function renderChart(albums) {
    const ctx = document.getElementById('timelineChart').getContext('2d');

    if (timelineChart) {
        timelineChart.destroy();
    }

    // Sort albums by date
    albums.sort((a, b) => new Date(a.release_date) - new Date(b.release_date));

    const labels = albums.map(a => `${a.name} (${a.release_date.substring(0, 4)})`);
    const dataPoints = albums.map(a => a.total_tracks); // Using total tracks as visual weight
    // A better metric would be popularity, but we don't have historical popularity.
    // Maybe we can just plot them on a time axis.

    // Let's make a scatter chart where x is time and y is total tracks (activity)
    const scatterData = albums.map(a => ({
        x: a.release_date,
        y: a.total_tracks,
        r: 10, // radius
        album: a.name
    }));

    timelineChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Tracks per Release',
                data: dataPoints,
                backgroundColor: 'rgba(29, 185, 84, 0.6)',
                borderColor: 'rgba(29, 185, 84, 1)',
                borderWidth: 1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    beginAtZero: true,
                    grid: {
                        color: '#282828'
                    }
                },
                x: {
                    grid: {
                        display: false
                    },
                    ticks: {
                        maxRotation: 45,
                        minRotation: 45
                    }
                }
            },
            plugins: {
                tooltip: {
                    callbacks: {
                        label: function(context) {
                            return `${context.label}: ${context.raw} tracks`;
                        }
                    }
                }
            }
        }
    });
}
