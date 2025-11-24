require('dotenv').config();
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

const CLIENT_ID = process.env.CLIENT_ID || '9a22beeaa8124af9abda0f1449807831';
const CLIENT_SECRET = process.env.CLIENT_SECRET || 'ea703bd579ff455eb50a7d9bb0412c07';

let accessToken = null;
let tokenExpirationTime = 0;

async function getAccessToken() {
    if (accessToken && Date.now() < tokenExpirationTime) {
        return accessToken;
    }

    try {
        const authString = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
        // axios post data as string for x-www-form-urlencoded
        const response = await axios.post('https://accounts.spotify.com/api/token',
            'grant_type=client_credentials',
            {
                headers: {
                    'Authorization': `Basic ${authString}`,
                    'Content-Type': 'application/x-www-form-urlencoded'
                }
            }
        );

        accessToken = response.data.access_token;
        tokenExpirationTime = Date.now() + (response.data.expires_in * 1000);
        console.log('Got new access token');
        return accessToken;
    } catch (error) {
        console.error('Error fetching access token:', error.message);
        throw error;
    }
}

// Middleware to ensure we have a token
async function withToken(req, res, next) {
    try {
        req.token = await getAccessToken();
        next();
    } catch (error) {
        res.status(500).json({ error: 'Failed to authenticate with Spotify' });
    }
}

app.get('/api/search', withToken, async (req, res) => {
    const query = req.query.q;
    if (!query) return res.status(400).json({ error: 'Missing query' });

    try {
        const response = await axios.get(`https://api.spotify.com/v1/search`, {
            headers: { 'Authorization': `Bearer ${req.token}` },
            params: { q: query, type: 'artist', limit: 5 }
        });
        res.json(response.data.artists.items);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/artist/:id/timeline', withToken, async (req, res) => {
    const artistId = req.params.id;
    try {
        // Fetch Artist Details
        const artistReq = axios.get(`https://api.spotify.com/v1/artists/${artistId}`, {
            headers: { 'Authorization': `Bearer ${req.token}` }
        });

        // Fetch Albums (Releases)
        const albumsReq = axios.get(`https://api.spotify.com/v1/artists/${artistId}/albums`, {
            headers: { 'Authorization': `Bearer ${req.token}` },
            params: { include_groups: 'album,single', limit: 50, market: 'US' } // Limit 50 to get a good chunk
        });

        // Fetch Top Tracks (Popularity proxy)
        const topTracksReq = axios.get(`https://api.spotify.com/v1/artists/${artistId}/top-tracks`, {
            headers: { 'Authorization': `Bearer ${req.token}` },
            params: { market: 'US' }
        });

        // Fetch Related Artists (Collaborations/Genre proxy)
        const relatedReq = axios.get(`https://api.spotify.com/v1/artists/${artistId}/related-artists`, {
            headers: { 'Authorization': `Bearer ${req.token}` }
        });

        console.log(`Fetching data for artist: ${artistId}`);
        const results = await Promise.allSettled([
            artistReq, albumsReq, topTracksReq, relatedReq
        ]);

        const [artistResult, albumsResult, topTracksResult, relatedResult] = results;

        if (artistResult.status === 'rejected') {
            console.error('Artist API failed:', artistResult.reason.message);
            if (artistResult.reason.response) console.error(artistResult.reason.response.data);
            return res.status(404).json({ error: 'Artist not found' });
        }

        if (albumsResult.status === 'rejected') console.error('Albums API failed:', albumsResult.reason.message);
        if (topTracksResult.status === 'rejected') console.error('Top Tracks API failed:', topTracksResult.reason.message);
        if (relatedResult.status === 'rejected') {
            console.error('Related Artists API failed:', relatedResult.reason.message);
            if (relatedResult.reason.response) console.error(relatedResult.reason.response.data);
        }

        const artist = artistResult.value.data;
        const albumsRaw = albumsResult.status === 'fulfilled' ? albumsResult.value.data.items : [];
        const topTracks = topTracksResult.status === 'fulfilled' ? topTracksResult.value.data.tracks : [];
        const relatedArtists = relatedResult.status === 'fulfilled' ? relatedResult.value.data.artists : [];

        // Process Albums & Extract Collaborators (Naive approach: check artist list on albums/tracks)
        // Since we only fetched albums, we don't have full track lists for all albums efficiently without more calls.
        // However, we can look at the album artists. If an album is a collab, it shows there.
        // For track-level collabs, we need track details. We have top-tracks.

        const uniqueAlbums = [];
        const seenNames = new Set();
        const collaborators = new Map(); // name -> {id, image, count}

        // Helper to add collaborator
        const addCollaborator = (artistObj) => {
            if (artistObj.id === artistId) return; // Skip self
            if (!collaborators.has(artistObj.id)) {
                collaborators.set(artistObj.id, {
                    id: artistObj.id,
                    name: artistObj.name,
                    count: 0
                });
            }
            collaborators.get(artistObj.id).count++;
        };

        // Sort if we have albums
        if (albumsRaw.length > 0) {
            albumsRaw.sort((a, b) => new Date(a.release_date) - new Date(b.release_date));

            for (const album of albumsRaw) {
                // Check album artists for collaborations
                album.artists.forEach(addCollaborator);

                const name = album.name.toLowerCase().replace(/\s*\(.*?\)\s*/g, '').trim();
                if (!seenNames.has(name)) {
                    seenNames.add(name);
                    uniqueAlbums.push({
                        name: album.name,
                        release_date: album.release_date,
                        release_date_precision: album.release_date_precision,
                        total_tracks: album.total_tracks,
                        image: album.images[0]?.url,
                        type: album.album_type,
                        id: album.id
                    });
                }
            }
        }

        // Check top tracks for collaborations
        topTracks.forEach(track => {
            track.artists.forEach(addCollaborator);
        });

        const sortedCollaborators = Array.from(collaborators.values())
            .sort((a, b) => b.count - a.count)
            .slice(0, 10);

        res.json({
            artist: artist,
            albums: uniqueAlbums,
            top_tracks: topTracks,
            related_artists: relatedArtists, // Keeping this as "Similar Artists"
            collaborations: sortedCollaborators
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: error.message });
    }
});

app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});
